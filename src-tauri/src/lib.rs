pub mod assistant;
pub mod audio;
pub mod commands;
pub mod computer_agent;
pub mod security;
pub mod storage;
pub mod system;

use std::sync::Mutex;
use std::time::Instant;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub struct AppState {
    pub computer_access_until: Mutex<Option<Instant>>,
    pub active_shortcut: Mutex<String>,
    pub minimize_to_tray: Mutex<bool>,
    pub activate_voice_on_summon: Mutex<bool>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            computer_access_until: Mutex::new(None),
            active_shortcut: Mutex::new("Ctrl+Shift+Q".to_string()),
            minimize_to_tray: Mutex::new(true),
            activate_voice_on_summon: Mutex::new(true),
        }
    }
}

pub fn toggle_orb_window(app: &AppHandle, activate_voice: bool) -> Result<bool, String> {
    let orb = app
        .get_webview_window("orb")
        .ok_or_else(|| "Floating orb window is not initialized".to_string())?;

    let visible = orb.is_visible().map_err(|e| e.to_string())?;
    if visible {
        orb.hide().map_err(|e| e.to_string())?;
        let _ = app.emit("nameless://orb-visibility", false);
        Ok(false)
    } else {
        orb.show().map_err(|e| e.to_string())?;
        orb.set_focus().map_err(|e| e.to_string())?;
        let _ = app.emit("nameless://orb-visibility", true);
        if activate_voice {
            let _ = app.emit("nameless://orb-activate-voice", true);
        }
        Ok(true)
    }
}

pub fn show_settings_window(app: &AppHandle) -> Result<(), String> {
    if let Some(settings_win) = app.get_webview_window("settings") {
        settings_win.show().map_err(|e| e.to_string())?;
        settings_win.unminimize().map_err(|e| e.to_string())?;
        settings_win.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn register_shortcut_internal(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    let parsed: Shortcut = accelerator
        .parse()
        .map_err(|e| format!("Invalid shortcut accelerator '{}': {}", accelerator, e))?;

    let gs = app.global_shortcut();

    if let Ok(state) = app.state::<AppState>().active_shortcut.lock() {
        if let Ok(old_shortcut) = state.parse::<Shortcut>() {
            let _ = gs.unregister(old_shortcut);
        }
    }

    if gs.is_registered(parsed) {
        return Err(format!(
            "Shortcut conflict detected: '{}' is already registered.",
            accelerator
        ));
    }

    gs.on_shortcut(parsed, |app_handle, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            let voice = app_handle
                .state::<AppState>()
                .activate_voice_on_summon
                .lock()
                .map(|v| *v)
                .unwrap_or(true);
            let _ = toggle_orb_window(app_handle, voice);
        }
    })
    .map_err(|e| {
        format!(
            "Could not register global shortcut '{}' (may be in use by Windows or another app): {}",
            accelerator, e
        )
    })?;

    if let Ok(mut current) = app.state::<AppState>().active_shortcut.lock() {
        *current = accelerator.to_string();
    }

    Ok(())
}

fn setup_system_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let toggle_orb_item = MenuItem::with_id(app, "toggle_orb", "Summon / Hide Orb (Ctrl+Shift+Q)", true, None::<&str>)?;
    let voice_item = MenuItem::with_id(app, "start_voice", "Start Voice Capture", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "open_settings", "Settings", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Nameless Desktop", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&toggle_orb_item, &voice_item, &settings_item, &quit_item])?;

    TrayIconBuilder::with_id("nameless-tray")
        .tooltip("Nameless Desktop — Voice AI Companion")
        .menu(&menu)
        .on_menu_event(|app_handle, event| match event.id.as_ref() {
            "toggle_orb" => {
                let _ = toggle_orb_window(app_handle, false);
            }
            "start_voice" => {
                let _ = toggle_orb_window(app_handle, true);
            }
            "open_settings" => {
                let _ = show_settings_window(app_handle);
            }
            "quit" => {
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = toggle_orb_window(tray.app_handle(), false);
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        .manage(AppState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = toggle_orb_window(app, false);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            storage::ensure_data_dirs()?;
            setup_system_tray(app)?;

            if storage::is_onboarding_completed() {
                if let Some(settings) = app.get_webview_window("settings") {
                    let _ = settings.hide();
                }
                if let Some(orb) = app.get_webview_window("orb") {
                    let _ = orb.show();
                }
            } else {
                if let Some(settings) = app.get_webview_window("settings") {
                    let _ = settings.show();
                    let _ = settings.set_focus();
                }
                if let Some(orb) = app.get_webview_window("orb") {
                    let _ = orb.hide();
                }
            }

            let persisted_shortcut = storage::load_persisted_shortcut()
                .unwrap_or_else(|| "Ctrl+Shift+Q".to_string());

            if let Err(err) = register_shortcut_internal(app.handle(), &persisted_shortcut) {
                tracing::warn!("Initial global shortcut registration warning: {}", err);
                let _ = app.handle().emit("nameless://shortcut-conflict", err);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let keep_in_tray = window
                    .app_handle()
                    .state::<AppState>()
                    .minimize_to_tray
                    .lock()
                    .map(|v| *v)
                    .unwrap_or(true);
                if keep_in_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::toggle_orb,
            commands::show_orb,
            commands::hide_orb,
            commands::open_settings_window,
            commands::is_native_setup_complete,
            commands::complete_native_setup,
            commands::quit_app,
            commands::update_global_shortcut,
            commands::set_desktop_preferences,
            commands::get_autostart_enabled,
            commands::set_autostart_enabled,
            commands::get_system_info,
            commands::get_battery_status,
            commands::execute_native_tool,
            commands::list_authorized_files,
            commands::get_provider_status,
            commands::stream_ai_chat,
            commands::store_openrouter_key,
            commands::has_openrouter_key,
            commands::test_openrouter_key,
            commands::test_saved_openrouter_key,
            commands::get_openrouter_models,
            commands::send_native_notification,
            commands::check_audio_devices,
            computer_agent::computer_agent_permission_state,
            computer_agent::computer_agent_enable_session,
            computer_agent::computer_agent_stop_session,
            computer_agent::computer_agent_capture_screen,
            computer_agent::computer_agent_execute,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nameless Desktop");
}
