# Nameless Desktop — Nameless Labs

**Nameless Desktop** is a Windows 10 and Windows 11 AI desktop companion built with **Tauri 2**, **Rust**, **React**, **TypeScript**, **Tailwind CSS**, **Framer Motion (`motion`)**, **OpenRouter**, **Ollama** (local fallback), and **Supabase** (optional cloud auth & sync with full local guest mode).

## Key Capabilities

- **Native Global Shortcut (`Ctrl + Shift + Q`)**: Registered via `tauri-plugin-global-shortcut` with conflict detection, customizable keybinding in Settings, Escape-to-dismiss, and optional immediate voice activation.
- **Floating AI Orb**: Frameless, transparent, always-on-top, draggable orb (`src/components/orb/FloatingOrb.tsx`) with six states (`idle`, `listening`, `thinking`, `speaking`, `executing`, `error`) and real WebAudio FFT waveform bars.
- **Voice-to-Voice Pipeline**: Real microphone capture (`getUserMedia` + `AudioContext` + `AnalyserNode`), `SpeechRecognition` STT (including continuous listening and `"Hey Nameless"` wake phrase filtering), and sentence-chunked `SpeechSynthesis` TTS with instant barge-in interruption.
- **OpenRouter + Ollama AI Intelligence**: Server-side / Rust-side SSE streaming, configurable model IDs (no hardcoded retired models), customizable system personality, bounded retries, request timeouts, token usage tracking, and automatic Ollama local fallback.
- **Permission-Gated Computer Tools**: Typed tools for system info, battery status, authorized workspace file search/read/organize, reminders, validated external URL opening, allowlisted Windows applications, volume, media playback, and user-approved screenshots. Zero arbitrary shell execution.
- **Personal Memory & Workspace**: Strict separation between temporary conversation history and user-approved persistent memories, plus Conversations, Authorized Files, Tasks & Reminders, Documents, and Activity History audit logs.
- **Windows Desktop Lifecycle**: System tray menu, minimize-to-tray, Start with Windows (`tauri-plugin-autostart`), native notifications, NSIS/MSI bundling, and GitHub Releases updater workflow.

## OpenRouter setup (Bring Your Own Key)

On first launch, paste your own OpenRouter API key in the setup wizard, or open **Settings → OpenRouter & Models** later. Nameless verifies the key with OpenRouter and stores it in the current Windows user's Credential Manager. The key is never written to localStorage, frontend settings, or the repository.

Create a key at [OpenRouter API Keys](https://openrouter.ai/keys). You control your OpenRouter account, model access, and usage costs. Nameless does not provide free model credits.

For developer builds only, `.env` may optionally contain `OPENROUTER_API_KEY` and `OPENROUTER_DEFAULT_MODEL`. A key saved through the app takes priority over the environment variable.

Optional local fallback:
```env
OLLAMA_BASE_URL="http://127.0.0.1:11434"
VITE_SUPABASE_URL=""
VITE_SUPABASE_ANON_KEY=""
```

## Running in Web / Express Companion Mode

```bash
npm install
npm run dev
```

Starts the full-stack Express + Vite server on `http://localhost:3000`.

## Building & Running Natively on Windows 10 / 11 (Tauri 2)

### Prerequisites
1. Windows 10 (1809+) or Windows 11 with **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11; NSIS installer bootstraps automatically on Windows 10).
2. **Rust** (`rustup` stable MSVC toolchain) and **Visual Studio C++ Build Tools**.
3. **Node.js 20+** and `@tauri-apps/cli` (`npm i -D @tauri-apps/cli` or `cargo install tauri-cli --version "^2"`).

### Commands
```bash
npm install
npx tauri dev
```

### Building Windows NSIS & MSI Installers
```bash
npx tauri build
```
Installers are emitted to `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`.

## Optional Supabase Setup
1. Create a Supabase project and run `supabase/migrations/001_initial_schema.sql` in the SQL Editor.
2. Enable Email auth (and Google OAuth provider if desired).
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to `.env` (never add a `service_role` key).

## Known Environment Notes & Limitations
- **Native Rust compilation**: Building the Windows `.exe` / `.msi` requires a Windows host (or the included `.github/workflows/release.yml` running on `windows-latest`) with Rust + MSVC installed.
- **OS-level Windows tools**: `open_application`, `adjust_volume`, `control_media`, and `take_screenshot` execute via Win32 / `xcap` inside the Tauri 2 Rust binary; in the Express web companion mode they report native-Windows requirements transparently while `get_system_info`, `get_battery_status`, `search_files`, `read_document`, `organize_files`, `open_website`, and `create_reminder` execute live.
- **Speech Recognition engine**: Browser/WebView2 `SpeechRecognition` uses the Chromium/Edge speech service and requires microphone permission.

## Electron Computer Agent (experimental)

The Electron runtime is being introduced alongside the existing Tauri runtime so the current desktop app is not replaced in one risky migration. The new Electron shell uses a hardened renderer (context isolation on, Node integration off) and a narrow typed preload bridge.

### Electron development

```bash
npm install
npm run electron:dev
```

### Build the Electron Windows installer

```bash
npm run electron:package
```

The NSIS installer is written to `release-electron/`. The first computer-use slice includes an explicitly armed, 60-second session, screen capture, pointer movement/clicking, and bounded text input. Screen capture and input are blocked unless the user enables the session. This is an early runtime foundation, not yet an autonomous agent: the planner, task UI, action approvals, verification loop, and end-to-end tests are still to be built.

See [Computer Agent Architecture](docs/COMPUTER_AGENT_ARCHITECTURE.md) for process boundaries, safety requirements, and the next implementation stages.
