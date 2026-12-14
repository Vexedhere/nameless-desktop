use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessageInput {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamChatRequest {
    pub request_id: String,
    pub provider: String,
    pub model: String,
    pub messages: Vec<ChatMessageInput>,
    pub temperature: Option<f32>,
    pub timeout_seconds: Option<u64>,
    pub max_retries: Option<u32>,
    pub fallback_to_ollama: Option<bool>,
    pub ollama_model: Option<String>,
    pub ollama_base_url: Option<String>,
    pub tools: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StreamDeltaEvent {
    pub request_id: String,
    pub delta: String,
    pub done: bool,
    pub provider: String,
    pub model: String,
    pub error: Option<String>,
}

pub async fn stream_chat_completion(
    app: &AppHandle,
    req: StreamChatRequest,
) -> Result<String, String> {
    let timeout = Duration::from_secs(req.timeout_seconds.unwrap_or(45).clamp(10, 120));
    let client = Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

    let max_retries = req.max_retries.unwrap_or(2).min(3);

    if req.provider == "openrouter" {
        match stream_openrouter_with_retry(&client, app, &req, max_retries).await {
            Ok(full) => return Ok(full),
            Err(err) => {
                if req.fallback_to_ollama.unwrap_or(false) {
                    tracing::warn!("OpenRouter failed ({}), falling back to local Ollama", err);
                    return match stream_ollama(&client, app, &req).await {
                        Ok(full) => Ok(full),
                        Err(fallback_error) => Err(format!(
                            "OpenRouter failed: {}. Local Ollama fallback also failed: {}",
                            err, fallback_error
                        )),
                    };
                }
                return Err(err);
            }
        }
    }

    stream_ollama(&client, app, &req).await
}

async fn stream_openrouter_with_retry(
    client: &Client,
    app: &AppHandle,
    req: &StreamChatRequest,
    max_retries: u32,
) -> Result<String, String> {
    let api_key = crate::storage::get_openrouter_api_key().ok_or_else(|| {
        "OpenRouter API key is not configured. Add OPENROUTER_API_KEY in Windows Credential Manager or environment variables.".to_string()
    })?;

    let mut attempt = 0;
    loop {
        match stream_openrouter_once(client, app, req, &api_key).await {
            Ok(content) => return Ok(content),
            Err(err) if attempt < max_retries => {
                attempt += 1;
                let backoff_ms = 500u64 * (1 << attempt);
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
                tracing::warn!("Retrying OpenRouter request (attempt {}): {}", attempt, err);
            }
            Err(err) => return Err(err),
        }
    }
}

async fn stream_openrouter_once(
    client: &Client,
    app: &AppHandle,
    req: &StreamChatRequest,
    api_key: &str,
) -> Result<String, String> {
    let mut payload = serde_json::json!({
        "model": req.model,
        "messages": req.messages,
        "temperature": req.temperature.unwrap_or(0.6),
        "stream": true,
    });
    if let Some(tools) = &req.tools {
        if !tools.is_empty() {
            payload["tools"] = serde_json::Value::Array(tools.clone());
            payload["tool_choice"] = serde_json::Value::String("auto".to_string());
        }
    }

    let response = client
        .post("https://openrouter.ai/api/v1/chat/completions")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("X-Title", "Nameless Desktop")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Network error connecting to OpenRouter: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("OpenRouter returned HTTP {}: {}", status, body));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut full_text = String::new();
    let mut tool_fragments: std::collections::BTreeMap<usize, serde_json::Value> = std::collections::BTreeMap::new();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("Stream read error: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(newline_idx) = buffer.find('\n') {
            let line = buffer[..newline_idx].trim().to_string();
            buffer.drain(..=newline_idx);

            if !line.starts_with("data:") {
                continue;
            }
            let data = line.trim_start_matches("data:").trim();
            if data == "[DONE]" {
                if !tool_fragments.is_empty() {
                    let mut calls = Vec::new();
                    for (_index, fragment) in tool_fragments {
                        let id = fragment["id"].as_str().unwrap_or("tool-call").to_string();
                        let name = fragment["function"]["name"].as_str().unwrap_or("").to_string();
                        let raw_args = fragment["function"]["arguments"].as_str().unwrap_or("{}");
                        if let Ok(args) = serde_json::from_str::<serde_json::Value>(raw_args) {
                            calls.push(serde_json::json!({ "id": id, "name": name, "args": args }));
                        }
                    }
                    let _ = app.emit("nameless://ai-tool-calls", serde_json::json!({
                        "request_id": req.request_id,
                        "toolCalls": calls
                    }));
                }
                let _ = app.emit(
                    "nameless://ai-stream",
                    StreamDeltaEvent {
                        request_id: req.request_id.clone(),
                        delta: String::new(),
                        done: true,
                        provider: "openrouter".to_string(),
                        model: req.model.clone(),
                        error: None,
                    },
                );
                return Ok(full_text);
            }

            if let Ok(json) = serde_json::from_str::<serde_json::Value>(data) {
                if let Some(delta) = json["choices"][0]["delta"]["content"].as_str() {
                    full_text.push_str(delta);
                    let _ = app.emit(
                        "nameless://ai-stream",
                        StreamDeltaEvent {
                            request_id: req.request_id.clone(),
                            delta: delta.to_string(),
                            done: false,
                            provider: "openrouter".to_string(),
                            model: req.model.clone(),
                            error: None,
                        },
                    );
                }
                if let Some(parts) = json["choices"][0]["delta"]["tool_calls"].as_array() {
                    for part in parts {
                        let index = part["index"].as_u64().unwrap_or(0) as usize;
                        let entry = tool_fragments.entry(index).or_insert_with(|| serde_json::json!({
                            "id": "", "function": { "name": "", "arguments": "" }
                        }));
                        if let Some(id) = part["id"].as_str() { entry["id"] = serde_json::Value::String(id.to_string()); }
                        if let Some(name) = part["function"]["name"].as_str() {
                            let current = entry["function"]["name"].as_str().unwrap_or("").to_string();
                            entry["function"]["name"] = serde_json::Value::String(format!("{}{}", current, name));
                        }
                        if let Some(args) = part["function"]["arguments"].as_str() {
                            let current = entry["function"]["arguments"].as_str().unwrap_or("").to_string();
                            entry["function"]["arguments"] = serde_json::Value::String(format!("{}{}", current, args));
                        }
                    }
                }
            }
        }
    }

    if full_text.trim().is_empty() {
        return Err(format!("OpenRouter connected but returned no response for model '{}'. Check model availability, account credits, and request limits.", req.model));
    }
    Ok(full_text)
}

async fn stream_ollama(
    client: &Client,
    app: &AppHandle,
    req: &StreamChatRequest,
) -> Result<String, String> {
    let base_url = req
        .ollama_base_url
        .clone()
        .unwrap_or_else(|| "http://127.0.0.1:11434".to_string());
    let model = req
        .ollama_model
        .clone()
        .unwrap_or_else(|| "llama3.2".to_string());

    let endpoint = format!("{}/api/chat", base_url.trim_end_matches('/'));
    let payload = serde_json::json!({
        "model": model,
        "messages": req.messages,
        "stream": true,
    });

    let response = client
        .post(&endpoint)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Could not reach local Ollama at {}: {}", base_url, e))?;

    if !response.status().is_success() {
        return Err(format!("Ollama returned HTTP {}", response.status()));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut full_text = String::new();

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("Ollama stream error: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(newline_idx) = buffer.find('\n') {
            let line = buffer[..newline_idx].trim().to_string();
            buffer.drain(..=newline_idx);
            if line.is_empty() {
                continue;
            }
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&line) {
                if let Some(delta) = json["message"]["content"].as_str() {
                    full_text.push_str(delta);
                    let _ = app.emit(
                        "nameless://ai-stream",
                        StreamDeltaEvent {
                            request_id: req.request_id.clone(),
                            delta: delta.to_string(),
                            done: false,
                            provider: "ollama".to_string(),
                            model: model.clone(),
                            error: None,
                        },
                    );
                }
                if json["done"].as_bool().unwrap_or(false) {
                    let _ = app.emit(
                        "nameless://ai-stream",
                        StreamDeltaEvent {
                            request_id: req.request_id.clone(),
                            delta: String::new(),
                            done: true,
                            provider: "ollama".to_string(),
                            model: model.clone(),
                            error: None,
                        },
                    );
                }
            }
        }
    }

    Ok(full_text)
}
