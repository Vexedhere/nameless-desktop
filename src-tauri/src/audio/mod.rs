use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct AudioSubsystemStatus {
    pub backend: String,
    pub webview_speech_ready: bool,
    pub privacy_mode: String,
}

pub fn get_audio_status() -> AudioSubsystemStatus {
    AudioSubsystemStatus {
        backend: "Windows WebView2 MediaDevices + SpeechSynthesis".to_string(),
        webview_speech_ready: true,
        privacy_mode: "Explicit user-triggered capture only; no background recording".to_string(),
    }
}
