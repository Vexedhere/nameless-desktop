use crate::security::{confine_path, resolve_approved_windows_app, validate_external_url};
use crate::storage::default_authorized_workspace;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use sysinfo::System;
use walkdir::WalkDir;

#[derive(Debug, Serialize)]
pub struct SystemInfoPayload {
    pub os_name: String,
    pub os_version: String,
    pub host_name: String,
    pub cpu_count: usize,
    pub cpu_brand: String,
    pub total_memory_gb: f64,
    pub used_memory_gb: f64,
    pub uptime_seconds: u64,
}

#[derive(Debug, Serialize)]
pub struct BatteryStatusPayload {
    pub available: bool,
    pub percent: Option<u8>,
    pub charging: Option<bool>,
    pub detail: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileEntryInfo {
    pub name: String,
    pub relative_path: String,
    pub is_directory: bool,
    pub size_bytes: u64,
    pub extension: String,
}

pub fn collect_system_info() -> SystemInfoPayload {
    let mut sys = System::new_all();
    sys.refresh_all();

    let cpu_brand = sys
        .cpus()
        .first()
        .map(|c| c.brand().to_string())
        .unwrap_or_else(|| "Unknown CPU".to_string());

    SystemInfoPayload {
        os_name: System::name().unwrap_or_else(|| "Windows".to_string()),
        os_version: System::long_os_version().unwrap_or_else(|| "Unknown".to_string()),
        host_name: System::host_name().unwrap_or_else(|| "Desktop".to_string()),
        cpu_count: sys.cpus().len(),
        cpu_brand,
        total_memory_gb: (sys.total_memory() as f64) / 1_073_741_824.0,
        used_memory_gb: (sys.used_memory() as f64) / 1_073_741_824.0,
        uptime_seconds: System::uptime(),
    }
}

#[cfg(windows)]
pub fn collect_battery_status() -> BatteryStatusPayload {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status = SYSTEM_POWER_STATUS::default();
    let ok = unsafe { GetSystemPowerStatus(&mut status).is_ok() };
    if !ok || status.BatteryLifePercent == 255 {
        return BatteryStatusPayload {
            available: false,
            percent: None,
            charging: None,
            detail: "AC desktop power or battery telemetry unavailable".to_string(),
        };
    }

    BatteryStatusPayload {
        available: true,
        percent: Some(status.BatteryLifePercent),
        charging: Some(status.ACLineStatus == 1),
        detail: if status.ACLineStatus == 1 {
            "Plugged in / Charging".to_string()
        } else {
            "Running on battery".to_string()
        },
    }
}

#[cfg(not(windows))]
pub fn collect_battery_status() -> BatteryStatusPayload {
    BatteryStatusPayload {
        available: false,
        percent: None,
        charging: None,
        detail: "Battery API available on Windows laptop targets".to_string(),
    }
}

#[cfg(windows)]
fn send_virtual_key(vk: u16) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };

    let down = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                ..Default::default()
            },
        },
    };
    let up = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                dwFlags: KEYEVENTF_KEYUP,
                ..Default::default()
            },
        },
    };

    unsafe {
        SendInput(&[down, up], std::mem::size_of::<INPUT>() as i32);
    }
    Ok(())
}

#[cfg(not(windows))]
fn send_virtual_key(_vk: u16) -> Result<(), String> {
    Err("Windows media/volume virtual key dispatch requires Windows 10/11".to_string())
}

pub fn open_approved_application(app_name: &str) -> Result<String, String> {
    let (exe, args) = resolve_approved_windows_app(app_name).map_err(|e| e.to_string())?;
    Command::new(exe)
        .args(args)
        .spawn()
        .map_err(|e| format!("Failed to launch {}: {}", exe, e))?;
    Ok(format!("Launched approved application '{}'", app_name))
}

pub fn open_validated_website(url: &str) -> Result<String, String> {
    let safe_url = validate_external_url(url).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", safe_url.as_str()])
            .spawn()
            .map_err(|e| format!("Failed to open browser: {}", e))?;
    }
    Ok(format!("Opened validated URL {}", safe_url))
}

pub fn search_authorized_files(query: &str, authorized_roots: &[PathBuf]) -> Result<Vec<FileEntryInfo>, String> {
    let q = query.to_ascii_lowercase();
    let mut results = Vec::new();
    let roots = if authorized_roots.is_empty() {
        vec![default_authorized_workspace()]
    } else {
        authorized_roots.to_vec()
    };

    for root in roots {
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(&root).max_depth(4).into_iter().filter_map(|e| e.ok()) {
            let path = entry.path();
            if path == root {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if q.is_empty() || name.to_ascii_lowercase().contains(&q) {
                let meta = entry.metadata().ok();
                let rel = path
                    .strip_prefix(&root)
                    .unwrap_or(path)
                    .to_string_lossy()
                    .replace('\\', "/");
                results.push(FileEntryInfo {
                    name,
                    relative_path: rel,
                    is_directory: entry.file_type().is_dir(),
                    size_bytes: meta.map(|m| m.len()).unwrap_or(0),
                    extension: path
                        .extension()
                        .map(|e| e.to_string_lossy().to_string())
                        .unwrap_or_default(),
                });
            }
            if results.len() >= 100 {
                break;
            }
        }
    }

    Ok(results)
}

pub fn read_authorized_document(relative_path: &str, authorized_roots: &[PathBuf]) -> Result<String, String> {
    let roots = if authorized_roots.is_empty() {
        vec![default_authorized_workspace()]
    } else {
        authorized_roots.to_vec()
    };
    let candidate = roots[0].join(relative_path);
    let safe_path = confine_path(&candidate, &roots).map_err(|e| e.to_string())?;
    let content = fs::read_to_string(&safe_path).map_err(|e| format!("Unable to read file: {}", e))?;
    Ok(content.chars().take(16_000).collect())
}

pub fn capture_primary_screenshot() -> Result<serde_json::Value, String> {
    let monitors = xcap::Monitor::all().map_err(|e| format!("Monitor enumeration failed: {}", e))?;
    let primary = monitors
        .into_iter()
        .find(|m| m.is_primary())
        .ok_or_else(|| "No primary display detected".to_string())?;
    let img = primary
        .capture_image()
        .map_err(|e| format!("Screenshot capture failed: {}", e))?;

    let mut png_bytes = Vec::new();
    let mut cursor = std::io::Cursor::new(&mut png_bytes);
    img.write_to(&mut cursor, xcap::image::ImageFormat::Png)
        .map_err(|e| format!("PNG encoding failed: {}", e))?;

    Ok(serde_json::json!({
        "width": img.width(),
        "height": img.height(),
        "mimeType": "image/png",
        "dataUrl": format!("data:image/png;base64,{}", STANDARD.encode(png_bytes)),
    }))
}

pub fn adjust_system_volume(action: &str, steps: u8) -> Result<String, String> {
    let clamped = steps.clamp(1, 15);
    match action {
        "up" => {
            for _ in 0..clamped {
                send_virtual_key(0xAF)?; // VK_VOLUME_UP
            }
            Ok(format!("Increased Windows system volume ({} steps)", clamped))
        }
        "down" => {
            for _ in 0..clamped {
                send_virtual_key(0xAE)?; // VK_VOLUME_DOWN
            }
            Ok(format!("Decreased Windows system volume ({} steps)", clamped))
        }
        "mute" => {
            send_virtual_key(0xAD)?; // VK_VOLUME_MUTE
            Ok("Toggled Windows system mute".to_string())
        }
        other => Err(format!("Unsupported volume action '{}'", other)),
    }
}

pub fn control_media_playback(action: &str) -> Result<String, String> {
    let (vk, label) = match action {
        "play_pause" => (0xB3, "Toggled media play/pause"),
        "next" => (0xB0, "Skipped to next track"),
        "previous" => (0xB1, "Returned to previous track"),
        "stop" => (0xB2, "Stopped media playback"),
        other => return Err(format!("Unsupported media action '{}'", other)),
    };
    send_virtual_key(vk)?;
    Ok(label.to_string())
}

pub fn organize_authorized_files(
    source_rel: &str,
    target_folder_rel: &str,
    authorized_roots: &[PathBuf],
) -> Result<String, String> {
    let roots = if authorized_roots.is_empty() {
        vec![default_authorized_workspace()]
    } else {
        authorized_roots.to_vec()
    };

    let src = confine_path(&roots[0].join(source_rel), &roots).map_err(|e| e.to_string())?;
    let dest_dir = confine_path(&roots[0].join(target_folder_rel), &roots).map_err(|e| e.to_string())?;
    fs::create_dir_all(&dest_dir).map_err(|e| e.to_string())?;

    let file_name = src
        .file_name()
        .ok_or_else(|| "Invalid source filename".to_string())?;
    let dest = confine_path(&dest_dir.join(file_name), &roots).map_err(|e| e.to_string())?;

    fs::rename(&src, &dest).map_err(|e| format!("Failed to move file: {}", e))?;
    Ok(format!("Moved '{}' into '{}'", source_rel, target_folder_rel))
}

pub fn diagnose_windows_error(code_or_symptom: &str) -> serde_json::Value {
    let info = collect_system_info();
    let query = code_or_symptom.trim();
    let mem_pct = if info.total_memory_gb > 0.0 {
        ((info.used_memory_gb / info.total_memory_gb) * 100.0).round()
    } else {
        0.0
    };

    let guidance = match query.to_ascii_uppercase().as_str() {
        s if s.contains("0X80070005") || s.contains("ACCESS DENIED") => {
            "Windows Error 0x80070005 indicates permission/access denial. Verify folder permissions, Windows Defender Controlled Folder Access, or run the installer with elevated privileges."
        }
        s if s.contains("0X80070002") => {
            "Windows Error 0x80070002 indicates missing system or update files. Run Windows Update Troubleshooter or verify system integrity via DISM / SFC."
        }
        s if s.contains("MEMORY") || s.contains("BSOD") || s.contains("STOPCODE") => {
            "Memory or stop-code issue detected. Check Windows Event Viewer (System log), verify GPU/chipset drivers, and run Windows Memory Diagnostic."
        }
        _ => {
            "Collected current host diagnostics. Inspect Windows Event Viewer (Application & System logs) for matching Event IDs alongside the resource metrics below."
        }
    };

    serde_json::json!({
        "query": query,
        "os": info.os_version,
        "cpu": info.cpu_brand,
        "memoryUsedPercent": mem_pct,
        "uptimeSeconds": info.uptime_seconds,
        "guidance": guidance,
    })
}

pub fn open_browser_and_search(browser: &str, platform: &str, query: &str) -> Result<serde_json::Value, String> {
    let encoded: String = url::form_urlencoded::byte_serialize(query.trim().as_bytes()).collect();
    if encoded.is_empty() {
        return Err("Search query cannot be empty".to_string());
    }

    let raw_url = match platform.trim().to_ascii_lowercase().as_str() {
        "youtube" => format!("https://www.youtube.com/results?search_query={}", encoded),
        "github" => format!("https://github.com/search?q={}", encoded),
        "amazon" => format!("https://www.amazon.com/s?k={}", encoded),
        "wikipedia" => format!("https://en.wikipedia.org/wiki/Special:Search?search={}", encoded),
        "reddit" => format!("https://www.reddit.com/search/?q={}", encoded),
        "maps" => format!("https://www.google.com/maps/search/{}", encoded),
        _ => format!("https://www.google.com/search?q={}", encoded),
    };

    let safe_url = validate_external_url(&raw_url).map_err(|e| e.to_string())?;
    let exe = match browser.trim().to_ascii_lowercase().as_str() {
        "chrome" => Some("chrome.exe"),
        "edge" => Some("msedge.exe"),
        _ => None,
    };

    #[cfg(windows)]
    {
        if let Some(browser_exe) = exe {
            if Command::new(browser_exe).arg(safe_url.as_str()).spawn().is_err() {
                Command::new("rundll32.exe")
                    .args(["url.dll,FileProtocolHandler", safe_url.as_str()])
                    .spawn()
                    .map_err(|e| format!("Failed to open browser: {}", e))?;
            }
        } else {
            Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", safe_url.as_str()])
                .spawn()
                .map_err(|e| format!("Failed to open default browser: {}", e))?;
        }
    }

    let _ = exe;
    Ok(serde_json::json!({
        "browser": browser,
        "platform": platform,
        "query": query,
        "validatedUrl": safe_url.as_str(),
        "message": format!("Opened {} to {} and searched for '{}'", browser, platform, query),
    }))
}




/// Executes a tightly-scoped desktop input action. Calls are gated by the
/// permission session in computer_agent.rs before reaching this function.
pub fn execute_computer_action(action: crate::computer_agent::ComputerAction) -> Result<serde_json::Value, String> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEINPUT, MOUSEEVENTF_ABSOLUTE,
            MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE,
            MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, KEYBDINPUT, INPUT_KEYBOARD,
            KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

        fn send(inputs: &[INPUT]) -> Result<(), String> {
            let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
            if sent as usize != inputs.len() { return Err("Windows rejected one or more desktop input events.".to_string()); }
            Ok(())
        }
        fn pointer(x: i32, y: i32, width: i32, height: i32) -> (i32, i32) {
            let max_x = (width - 1).max(1) as f64;
            let max_y = (height - 1).max(1) as f64;
            (((x.max(0).min(width - 1)) as f64 / max_x * 65535.0).round() as i32,
             ((y.max(0).min(height - 1)) as f64 / max_y * 65535.0).round() as i32)
        }
        let width = unsafe { GetSystemMetrics(SM_CXSCREEN) };
        let height = unsafe { GetSystemMetrics(SM_CYSCREEN) };
        if width <= 0 || height <= 0 { return Err("Unable to determine primary display dimensions.".to_string()); }

        match action {
            crate::computer_agent::ComputerAction::Move { x, y } => {
                let (dx, dy) = pointer(x, y, width, height);
                let input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx, dy, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE,
                    time: 0, dwExtraInfo: 0,
                }}};
                send(&[input])?;
            }
            crate::computer_agent::ComputerAction::Click { x, y, button: None } => {
                let (dx, dy) = pointer(x, y, width, height);
                let move_input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx, dy, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE,
                    time: 0, dwExtraInfo: 0,
                }}};
                let down = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx: 0, dy: 0, mouseData: 0, dwFlags: MOUSEEVENTF_LEFTDOWN, time: 0, dwExtraInfo: 0,
                }}};
                let up = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx: 0, dy: 0, mouseData: 0, dwFlags: MOUSEEVENTF_LEFTUP, time: 0, dwExtraInfo: 0,
                }}};
                send(&[move_input, down, up])?;
            }
            crate::computer_agent::ComputerAction::Click { x, y, button: Some(button) } => {
                let (dx, dy) = pointer(x, y, width, height);
                let move_input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx, dy, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE,
                    time: 0, dwExtraInfo: 0,
                }}};
                let (down_flag, up_flag) = if button == "right" {
                    (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP)
                } else if button == "left" {
                    (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP)
                } else { return Err("Only left and right clicks are supported.".to_string()); };
                let down = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx: 0, dy: 0, mouseData: 0, dwFlags: down_flag, time: 0, dwExtraInfo: 0,
                }}};
                let up = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT {
                    dx: 0, dy: 0, mouseData: 0, dwFlags: up_flag, time: 0, dwExtraInfo: 0,
                }}};
                send(&[move_input, down, up])?;
            }
            crate::computer_agent::ComputerAction::Type { text } => {
                if text.chars().count() > 500 { return Err("Text entry is limited to 500 characters per action.".to_string()); }
                let mut inputs = Vec::with_capacity(text.encode_utf16().count() * 2);
                for unit in text.encode_utf16() {
                    let down = INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0), wScan: unit, dwFlags: KEYEVENTF_UNICODE,
                        time: 0, dwExtraInfo: 0,
                    }}};
                    let up = INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0), wScan: unit, dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                        time: 0, dwExtraInfo: 0,
                    }}};
                    inputs.push(down); inputs.push(up);
                }
                if !inputs.is_empty() { send(&inputs)?; }
            }
        }
        Ok(serde_json::json!({ "ok": true }))
    }
    #[cfg(not(windows))]
    { let _ = action; Err("Computer input is currently supported on Windows 10/11 only.".to_string()) }
}
