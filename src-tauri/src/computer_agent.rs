use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::State;
use crate::AppState;

const SESSION_SECONDS: u64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputerPermission {
    pub active: bool,
    pub expires_at_ms: Option<u128>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ComputerAction {
    Move { x: i32, y: i32 },
    Click { x: i32, y: i32, button: Option<String> },
    Type { text: String },
}

fn session_status(state: &AppState) -> Result<ComputerPermission, String> {
    let mut guard = state.computer_access_until.lock().map_err(|_| "Computer permission state is unavailable".to_string())?;
    if let Some(until) = *guard {
        if Instant::now() < until {
            return Ok(ComputerPermission {
                active: true,
                expires_at_ms: Some(until.saturating_duration_since(Instant::now()).as_millis()),
            });
        }
        *guard = None;
    }
    Ok(ComputerPermission { active: false, expires_at_ms: None })
}

#[tauri::command]
pub fn computer_agent_permission_state(state: State<'_, AppState>) -> Result<ComputerPermission, String> {
    session_status(&state)
}

#[tauri::command]
pub fn computer_agent_enable_session(state: State<'_, AppState>) -> Result<ComputerPermission, String> {
    let until = Instant::now() + Duration::from_secs(SESSION_SECONDS);
    *state.computer_access_until.lock().map_err(|_| "Computer permission state is unavailable".to_string())? = Some(until);
    Ok(ComputerPermission { active: true, expires_at_ms: Some(SESSION_SECONDS as u128 * 1000) })
}

#[tauri::command]
pub fn computer_agent_stop_session(state: State<'_, AppState>) -> Result<(), String> {
    *state.computer_access_until.lock().map_err(|_| "Computer permission state is unavailable".to_string())? = None;
    Ok(())
}

#[tauri::command]
pub fn computer_agent_capture_screen(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    session_status(&state)?;
    if !session_status(&state)?.active { return Err("Enable a computer access session before capturing the screen.".to_string()); }
    crate::system::capture_primary_screenshot()
}

#[tauri::command]
pub fn computer_agent_execute(state: State<'_, AppState>, action: ComputerAction) -> Result<serde_json::Value, String> {
    if !session_status(&state)?.active { return Err("Computer access is paused. Enable a new session before controlling the desktop.".to_string()); }
    crate::system::execute_computer_action(action)
}
