# Nameless Computer Agent — Native Tauri Architecture

## Decision
Use the existing Tauri 2 + Rust + React stack. Do not add Electron or maintain a second desktop shell.

## Existing capabilities to reuse
- Native screenshot capture already exists in `src-tauri/src/system/mod.rs` through xcap.
- Native tool execution, approved application launching, browser search, workspace confinement, and AI streaming already exist.
- OpenRouter and Gemini provider plumbing, voice engine, onboarding, orb, and task UI remain the existing app's foundation.

## New computer-agent boundary
- React renderer presents the task, consent state, live preview, action timeline, and Stop control.
- Tauri commands expose only typed, narrow operations.
- Rust owns screen capture and desktop input. Model output is untrusted and validated again in Rust.
- A computer-access session is explicitly enabled by the user and expires after 60 seconds. Stop revokes it immediately.
- Screen capture and all input operations must reject calls when the session is inactive.

## Action contract
The initial typed action set is deliberately small: pointer move, left/right click, and bounded text entry. No arbitrary shell, PowerShell, filesystem deletion, credential access, or unrestricted process launch is exposed through this agent.

## Required next steps
1. Finish and test Windows input dispatch and permission expiry in native Rust.
2. Add a dedicated Computer Agent workspace with a persistent access indicator and immediate Stop.
3. Add screenshot preview with explicit opt-in before any frame is transmitted to a cloud model.
4. Add an observe -> plan -> approve -> act -> verify loop with action budgets, timeouts, and per-action confirmation for sensitive operations.
5. Add unit/integration tests and Windows installer CI before publishing a release.
