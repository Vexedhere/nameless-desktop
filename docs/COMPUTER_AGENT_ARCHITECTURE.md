# Nameless Computer Agent — Electron Architecture

## Goal
Give Nameless Desktop a permission-gated computer-use runtime while keeping the existing React UI and AI provider stack.

## Process boundaries
- Renderer (src/): UI, task timeline, consent prompts, model responses. No Node.js access.
- Preload (electron/preload.ts): narrow, typed IPC bridge exposed as window.namelessComputer.
- Main (electron/main.ts): owns screen capture and native input. Validates every IPC request.
- Agent services (src/services/): renderer-facing typed client; future planner and tool-loop adapters live here.
- Shared contracts (shared/): serializable action and result types only.

## Initial runtime slice
1. User explicitly enables a 60-second computer-control session.
2. The main process exposes a permission-state check and can immediately disarm the session.
3. Screen capture is available only while the session is armed.
4. Pointer movement, left/right click, and bounded text typing are available only while armed.
5. Coordinates are clamped to the primary display; text input is capped at 2,000 characters.
6. The renderer has no direct Node integration and receives only the narrow preload bridge.

## Safety requirements before autonomous planning
- Show a persistent visible Computer access active indicator and an immediate Stop control.
- Require per-action approval for destructive, financial, account, messaging, or external submission actions.
- Never expose arbitrary shell, PowerShell, filesystem deletion, credential access, or unrestricted URL execution as model tools.
- Keep an auditable task/action timeline and redact secrets from screenshots before sending them to a model where possible.
- Validate all model-proposed actions in the main process; model output is untrusted input.
- Add explicit user opt-in before screen frames are sent to a cloud model.

## Next implementation stages
- Add a Computer Agent workspace with live screen preview, task plan, action queue, approvals, and stop control.
- Add a structured planner adapter using the existing OpenRouter/Gemini provider configuration.
- Add bounded observe -> plan -> approve -> act -> verify loops, with a strict action budget and timeout.
- Add Windows packaging and automated smoke tests for the Electron runtime.
