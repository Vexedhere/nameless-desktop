use crate::assistant::{stream_chat_completion, StreamChatRequest};
use crate::audio::{get_audio_status, AudioSubsystemStatus};
use crate::storage::{
    default_authorized_workspace, get_openrouter_api_key, persist_shortcut, save_openrouter_api_key,
};
use crate::system::{
    adjust_system_volume, capture_primary_screenshot, collect_battery_status, collect_system_info,
    control_media_playback, diagnose_windows_error, open_approved_application,
    open_browser_and_search, open_validated_website, organize_authorized_files,
    read_authorized_document, search_authorized_files, BatteryStatusPayload, FileEntryInfo,
    SystemInfoPayload,
};
use crate::{register_shortcut_internal, show_settings_window, toggle_orb_window, AppState};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;

#[tauri::command]
pub fn toggle_orb(app: AppHandle, activate_voice: Option<bool>) -> Result<bool, String> {
    toggle_orb_window(&app, activate_voice.unwrap_or(false))
}

#[tauri::command]
pub fn show_orb(app: AppHandle) -> Result<(), String> {
    let orb = app
        .get_webview_window("orb")
        .ok_or_else(|| "Floating orb window is not initialized".to_string())?;
    orb.show().map_err(|e| e.to_string())?;
    orb.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn hide_orb(app: AppHandle) -> Result<(), String> {
    if let Some(orb) = app.get_webview_window("orb") {
        orb.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle) -> Result<(), String> {
    show_settings_window(&app)
}

#[tauri::command]
pub fn is_native_setup_complete() -> bool {
    crate::storage::is_onboarding_completed()
}

#[tauri::command]
pub fn complete_native_setup(app: AppHandle) -> Result<(), String> {
    crate::storage::mark_onboarding_completed()?;
    if let Some(settings) = app.get_webview_window("settings") {
        settings.hide().map_err(|e| e.to_string())?;
    }
    let orb = app
        .get_webview_window("orb")
        .ok_or_else(|| "Floating orb window is not initialized".to_string())?;
    orb.show().map_err(|e| e.to_string())?;
    orb.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub fn update_global_shortcut(app: AppHandle, accelerator: String) -> Result<String, String> {
    register_shortcut_internal(&app, &accelerator)?;
    persist_shortcut(&accelerator)?;
    Ok(accelerator)
}

#[tauri::command]
pub fn set_desktop_preferences(
    state: State<'_, AppState>,
    minimize_to_tray: bool,
    activate_voice_on_summon: bool,
) -> Result<(), String> {
    if let Ok(mut guard) = state.minimize_to_tray.lock() {
        *guard = minimize_to_tray;
    }
    if let Ok(mut guard) = state.activate_voice_on_summon.lock() {
        *guard = activate_voice_on_summon;
    }
    Ok(())
}

#[tauri::command]
pub fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| e.to_string())?;
    } else {
        autolaunch.disable().map_err(|e| e.to_string())?;
    }
    autolaunch.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_system_info() -> SystemInfoPayload {
    collect_system_info()
}

#[tauri::command]
pub fn get_battery_status() -> BatteryStatusPayload {
    collect_battery_status()
}

#[tauri::command]
pub fn list_authorized_files(query: Option<String>, roots: Option<Vec<String>>) -> Result<Vec<FileEntryInfo>, String> {
    let paths: Vec<PathBuf> = roots
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .collect();
    search_authorized_files(&query.unwrap_or_default(), &paths)
}

#[tauri::command]
pub fn execute_native_tool(
    tool_name: String,
    args: serde_json::Value,
    authorized_roots: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let roots: Vec<PathBuf> = authorized_roots
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .collect();

    match tool_name.as_str() {
        "open_application" => {
            let app = args["appName"].as_str().unwrap_or_default();
            Ok(serde_json::json!({ "message": open_approved_application(app)? }))
        }
        "open_website" => {
            let url = args["url"].as_str().unwrap_or_default();
            Ok(serde_json::json!({ "message": open_validated_website(url)? }))
        }
        "search_files" => {
            let query = args["query"].as_str().unwrap_or_default();
            let files = search_authorized_files(query, &roots)?;
            Ok(serde_json::json!({ "files": files }))
        }
        "read_document" => {
            let path = args["relativePath"].as_str().unwrap_or_default();
            let content = read_authorized_document(path, &roots)?;
            Ok(serde_json::json!({ "relativePath": path, "content": content }))
        }
        "take_screenshot" => capture_primary_screenshot(),
        "adjust_volume" => {
            let action = args["action"].as_str().unwrap_or("mute");
            let steps = args["steps"].as_u64().unwrap_or(2) as u8;
            Ok(serde_json::json!({ "message": adjust_system_volume(action, steps)? }))
        }
        "control_media" => {
            let action = args["action"].as_str().unwrap_or("play_pause");
            Ok(serde_json::json!({ "message": control_media_playback(action)? }))
        }
        "get_battery_status" => Ok(serde_json::to_value(collect_battery_status()).map_err(|e| e.to_string())?),
        "get_system_info" => Ok(serde_json::to_value(collect_system_info()).map_err(|e| e.to_string())?),
        "organize_files" => {
            let src = args["sourcePath"].as_str().unwrap_or_default();
            let dest = args["targetFolder"].as_str().unwrap_or_default();
            Ok(serde_json::json!({ "message": organize_authorized_files(src, dest, &roots)? }))
        }
        "diagnose_windows_error" => {
            let query = args["symptom"].as_str().unwrap_or_default();
            Ok(diagnose_windows_error(query))
        }
        "open_and_search" => {
            let browser = args["browser"].as_str().unwrap_or("chrome");
            let platform = args["platform"].as_str().unwrap_or("google");
            let query = args["query"].as_str().unwrap_or_default();
            open_browser_and_search(browser, platform, query)
        }
        other => Err(format!("Unknown native tool '{}'", other)),
    }
}

#[tauri::command]
pub async fn get_provider_status() -> serde_json::Value {
    let base_url = "http://127.0.0.1:11434";
    let mut ollama_models: Vec<String> = Vec::new();
    let mut ollama_reachable = false;

    if let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(2))
        .build()
    {
        if let Ok(response) = client.get(format!("{}/api/tags", base_url)).send().await {
            if response.status().is_success() {
                if let Ok(payload) = response.json::<serde_json::Value>().await {
                    ollama_reachable = true;
                    ollama_models = payload["models"]
                        .as_array()
                        .map(|models| models.iter().filter_map(|model| model["name"].as_str().map(|name| name.to_string())).collect())
                        .unwrap_or_default();
                }
            }
        }
    }

    serde_json::json!({
        "runtime": "tauri-windows",
        "openrouter": {
            "configured": get_openrouter_api_key().is_some(),
            "defaultModel": std::env::var("OPENROUTER_DEFAULT_MODEL").unwrap_or_else(|_| "openai/gpt-4o-mini".to_string()),
        },
        "ollama": {
            "reachable": ollama_reachable,
            "baseUrl": base_url,
            "models": ollama_models,
        },
        "authorizedRoot": default_authorized_workspace().display().to_string(),
    })
}

#[tauri::command]
pub async fn stream_ai_chat(app: AppHandle, request: StreamChatRequest) -> Result<String, String> {
    stream_chat_completion(&app, request).await
}

#[tauri::command]
pub fn store_openrouter_key(api_key: String) -> Result<bool, String> {
    save_openrouter_api_key(&api_key)?;
    Ok(get_openrouter_api_key().is_some())
}

#[tauri::command]
pub fn has_openrouter_key() -> bool {
    get_openrouter_api_key().is_some()
}

async fn verify_openrouter_key(key: &str) -> Result<serde_json::Value, String> {
    let key = key.trim();
    if !key.starts_with("sk-or-") || key.len() < 20 {
        return Err("That does not look like a valid OpenRouter API key.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Could not create the OpenRouter connection: {}", e))?;
    let response = client
        .get("https://openrouter.ai/api/v1/auth/key")
        .bearer_auth(key)
        .header("X-Title", "Nameless Desktop")
        .send()
        .await
        .map_err(|e| format!("Could not reach OpenRouter: {}. Check your internet connection, firewall, or proxy settings.", e))?;
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(match status.as_u16() {
            401 | 403 => "OpenRouter rejected this key. Check that it is correct and enabled.".to_string(),
            429 => "OpenRouter rate-limited verification. Try again shortly.".to_string(),
            code => format!("OpenRouter verification failed (HTTP {}): {}", code, body),
        });
    }
    Ok(serde_json::json!({ "valid": true, "message": "OpenRouter connection verified successfully." }))
}

#[tauri::command]
pub async fn test_openrouter_key(api_key: String) -> Result<serde_json::Value, String> {
    verify_openrouter_key(&api_key).await
}

#[tauri::command]
pub async fn test_saved_openrouter_key() -> Result<serde_json::Value, String> {
    let key = get_openrouter_api_key()
        .ok_or_else(|| "No saved OpenRouter key found. Add your API key first.".to_string())?;
    verify_openrouter_key(&key).await
}

#[tauri::command]
pub async fn get_openrouter_models() -> Result<Vec<serde_json::Value>, String> {
    let key = get_openrouter_api_key().ok_or_else(|| "Add your OpenRouter API key first.".to_string())?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get("https://openrouter.ai/api/v1/models")
        .bearer_auth(key)
        .header("X-Title", "Nameless Desktop")
        .send()
        .await
        .map_err(|e| format!("Unable to retrieve models from OpenRouter: {}", e))?;
    if !response.status().is_success() {
        return Err(format!("OpenRouter model catalogue returned HTTP {}.", response.status()));
    }
    let payload: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    let models = payload["data"].as_array().ok_or_else(|| "OpenRouter returned an unexpected model catalogue.".to_string())?;
    let mut result: Vec<serde_json::Value> = models.iter().filter_map(|m| {
        let id = m["id"].as_str()?;
        let name = m["name"].as_str().unwrap_or(id);
        Some(serde_json::json!({
            "id": id,
            "name": name,
            "provider": "openrouter",
            "contextLength": m["context_length"].as_u64()
        }))
    }).collect();
    result.sort_by(|a,b| a["name"].as_str().unwrap_or("").cmp(b["name"].as_str().unwrap_or("")));
    Ok(result)
}

#[tauri::command]
pub fn send_native_notification(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn check_audio_devices() -> AudioSubsystemStatus {
    get_audio_status()
}
