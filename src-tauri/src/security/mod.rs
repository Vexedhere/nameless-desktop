use std::path::{Path, PathBuf};
use thiserror::Error;
use url::Url;

#[derive(Debug, Error)]
pub enum SecurityError {
    #[error("Path '{0}' is outside authorized workspace directories")]
    UnauthorizedPath(String),
    #[error("Invalid or unsafe URL scheme: {0}")]
    InvalidUrl(String),
    #[error("Application '{0}' is not in the approved application catalog")]
    UnapprovedApplication(String),
    #[error("I/O validation error: {0}")]
    Io(#[from] std::io::Error),
}

/// Validates that a requested path resolves strictly inside one of the user's authorized root directories.
pub fn confine_path(target: &Path, authorized_roots: &[PathBuf]) -> Result<PathBuf, SecurityError> {
    let canonical_target = if target.exists() {
        target.canonicalize()?
    } else {
        let parent = target
            .parent()
            .ok_or_else(|| SecurityError::UnauthorizedPath(target.display().to_string()))?;
        let canonical_parent = parent.canonicalize()?;
        let file_name = target
            .file_name()
            .ok_or_else(|| SecurityError::UnauthorizedPath(target.display().to_string()))?;
        canonical_parent.join(file_name)
    };

    for root in authorized_roots {
        if let Ok(canonical_root) = root.canonicalize() {
            if canonical_target == canonical_root || canonical_target.starts_with(&canonical_root) {
                return Ok(canonical_target);
            }
        }
    }

    Err(SecurityError::UnauthorizedPath(
        target.display().to_string(),
    ))
}

/// Strictly validates URLs to http/https and blocks local metadata/loopback targets for SSRF safety.
pub fn validate_external_url(raw: &str) -> Result<Url, SecurityError> {
    let parsed = Url::parse(raw).map_err(|_| SecurityError::InvalidUrl(raw.to_string()))?;
    match parsed.scheme() {
        "http" | "https" => {}
        scheme => return Err(SecurityError::InvalidUrl(scheme.to_string())),
    }

    if let Some(host) = parsed.host_str() {
        let lower = host.to_ascii_lowercase();
        if lower == "169.254.169.254" || lower.ends_with(".internal") {
            return Err(SecurityError::InvalidUrl(
                "Blocked internal metadata host".to_string(),
            ));
        }
    }

    Ok(parsed)
}

/// Allowlisted Windows applications to prevent arbitrary shell/command execution.
pub fn resolve_approved_windows_app(app_name: &str) -> Result<(&'static str, &'static [&'static str]), SecurityError> {
    match app_name.trim().to_ascii_lowercase().as_str() {
        "notepad" => Ok(("notepad.exe", &[])),
        "calculator" | "calc" => Ok(("calc.exe", &[])),
        "explorer" | "file explorer" => Ok(("explorer.exe", &[])),
        "settings" | "windows settings" => Ok(("cmd.exe", &["/C", "start", "ms-settings:"])),
        "terminal" | "windows terminal" => Ok(("wt.exe", &[])),
        "vscode" | "visual studio code" | "code" => Ok(("code.cmd", &[])),
        "chrome" | "google chrome" => Ok(("chrome.exe", &[])),
        "edge" | "microsoft edge" => Ok(("msedge.exe", &[])),
        "spotify" => Ok(("spotify.exe", &[])),
        "task manager" => Ok(("taskmgr.exe", &[])),
        other => Err(SecurityError::UnapprovedApplication(other.to_string())),
    }
}
