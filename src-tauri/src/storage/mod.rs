use keyring::Entry;
use std::fs;
use std::path::PathBuf;

const KEYRING_SERVICE: &str = "ai.namelesslabs.desktop";
const OPENROUTER_KEY_ACCOUNT: &str = "openrouter_api_key";

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("NamelessLabs").join("NamelessDesktop")
}

pub fn default_authorized_workspace() -> PathBuf {
    let docs = dirs::document_dir().unwrap_or_else(app_data_dir);
    docs.join("NamelessWorkspace")
}

pub fn ensure_data_dirs() -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(app_data_dir())?;
    fs::create_dir_all(default_authorized_workspace())?;
    Ok(())
}

pub fn persist_shortcut(accelerator: &str) -> Result<(), String> {
    let path = app_data_dir().join("shortcut.json");
    let payload = serde_json::json!({ "accelerator": accelerator });
    fs::write(&path, payload.to_string()).map_err(|e| e.to_string())
}

pub fn load_persisted_shortcut() -> Option<String> {
    let path = app_data_dir().join("shortcut.json");
    let content = fs::read_to_string(path).ok()?;
    let json: serde_json::Value = serde_json::from_str(&content).ok()?;
    json.get("accelerator")?.as_str().map(|s| s.to_string())
}

/// Stores the user's OpenRouter API key in Windows Credential Manager (never in frontend storage).
pub fn save_openrouter_api_key(key: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, OPENROUTER_KEY_ACCOUNT).map_err(|e| e.to_string())?;
    if key.trim().is_empty() {
        let _ = entry.delete_credential();
        return Ok(());
    }
    entry.set_password(key.trim()).map_err(|e| e.to_string())
}

/// Retrieves the OpenRouter API key from Windows Credential Manager or process environment.
pub fn get_openrouter_api_key() -> Option<String> {
    // Prefer the key explicitly saved by this Windows user in Credential Manager.
    if let Ok(entry) = Entry::new(KEYRING_SERVICE, OPENROUTER_KEY_ACCOUNT) {
        if let Ok(key) = entry.get_password() {
            if !key.trim().is_empty() {
                return Some(key);
            }
        }
    }
    // Environment variable remains available for developer / CI builds.
    std::env::var("OPENROUTER_API_KEY").ok().filter(|k| !k.trim().is_empty())
}

/// Persists first-run completion outside WebView storage so native startup can
/// choose the correct window before the React app has hydrated.
pub fn mark_onboarding_completed() -> Result<(), String> {
    let path = app_data_dir().join("onboarding-complete.flag");
    fs::write(path, "completed").map_err(|e| format!("Could not save setup completion: {}", e))
}

pub fn is_onboarding_completed() -> bool {
    let path = app_data_dir().join("onboarding-complete.flag");
    fs::read_to_string(path).map(|value| value.trim() == "completed").unwrap_or(false)
}
