import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getOpenAIToolSchemas } from './toolCatalog.ts';
import type {
  AIProviderId,
  ModelOption,
  ProviderStatus,
  TokenUsage,
  ToolName,
  WorkspaceFileEntry,
} from '../types/index.ts';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function saveOpenRouterKey(apiKey: string): Promise<void> {
  if (!isTauriRuntime()) throw new Error('Secure API-key storage is available in the installed Windows desktop app.');
  await invoke('store_openrouter_key', { apiKey });
}

export async function testOpenRouterKey(apiKey: string): Promise<{ valid: boolean; message: string }> {
  if (!isTauriRuntime()) throw new Error('Key verification requires the installed Windows desktop app.');
  return await invoke<{ valid: boolean; message: string }>('test_openrouter_key', { apiKey });
}

export async function testSavedOpenRouterConnection(): Promise<{ valid: boolean; message: string }> {
  if (!isTauriRuntime()) throw new Error('Saved-key verification requires the installed Windows desktop app.');
  return await invoke<{ valid: boolean; message: string }>('test_saved_openrouter_key');
}

export async function isNativeSetupComplete(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return await invoke<boolean>('is_native_setup_complete');
}

export async function completeNativeSetupAndShowOrb(): Promise<void> {
  if (!isTauriRuntime()) return;
  // Allow the store's debounced local persistence to finish before the orb window hydrates.
  await new Promise((resolve) => window.setTimeout(resolve, 550));
  await invoke('complete_native_setup');
}

export async function removeOpenRouterKey(): Promise<void> {
  if (!isTauriRuntime()) throw new Error('Key removal requires the installed Windows desktop app.');
  await invoke('store_openrouter_key', { apiKey: '' });
}

export async function fetchProviderStatus(): Promise<ProviderStatus> {
  if (isTauriRuntime()) {
    try {
      const nativeStatus = await invoke<{
        runtime: 'tauri-windows';
        openrouter: { configured: boolean; defaultModel: string };
        ollama?: { reachable: boolean; baseUrl: string; models: string[] };
        authorizedRoot: string;
      }>('get_provider_status');

      return {
        runtime: 'tauri-windows',
        openrouter: nativeStatus.openrouter,
        ollama: nativeStatus.ollama ?? { reachable: false, baseUrl: 'http://127.0.0.1:11434', models: [] },
        supabase: {
          configured: Boolean(
            import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
          ),
        },
        authorizedRoot: nativeStatus.authorizedRoot,
      };
    } catch {
      // fall through to Express API if running Tauri dev against Express
    }
  }

  const res = await fetch('/api/ai/status');
  if (!res.ok) {
    throw new Error('Failed to fetch provider status');
  }
  return (await res.json()) as ProviderStatus;
}

export async function fetchAvailableModels(): Promise<{
  openrouter: ModelOption[];
  ollama: ModelOption[];
}> {
  if (isTauriRuntime()) {
    try {
      const openrouter = await invoke<ModelOption[]>('get_openrouter_models');
      return { openrouter, ollama: [] };
    } catch {
      return { openrouter: [], ollama: [] };
    }
  }
  const res = await fetch('/api/ai/models');
  if (!res.ok) {
    return { openrouter: [], ollama: [] };
  }
  return (await res.json()) as { openrouter: ModelOption[]; ollama: ModelOption[] };
}

export interface StreamChatParams {
  provider: AIProviderId;
  model: string;
  ollamaModel: string;
  fallbackToOllama: boolean;
  messages: Array<{ role: string; content: string }>;
  temperature: number;
  timeoutSeconds: number;
  maxRetries: number;
  enableTools: boolean;
  signal?: AbortSignal;
  onDelta: (chunk: string, meta: { provider: AIProviderId; model: string }) => void;
  onToolCalls?: (calls: Array<{ id: string; name: ToolName; args: Record<string, unknown> }>) => void;
  onUsage?: (usage: TokenUsage) => void;
}

export async function streamChat(params: StreamChatParams): Promise<{
  fullText: string;
  provider: AIProviderId;
  model: string;
}> {
  if (isTauriRuntime()) {
    const requestId = crypto.randomUUID();
    const unlistenDelta = await listen<{
      request_id: string; delta: string; done: boolean; provider: AIProviderId; model: string; error?: string | null;
    }>('nameless://ai-stream', (event) => {
      const payload = event.payload;
      if (payload.request_id !== requestId || !payload.delta) return;
      params.onDelta(payload.delta, { provider: payload.provider, model: payload.model });
    });
    const unlistenTools = await listen<{ request_id: string; toolCalls: Array<{ id: string; name: ToolName; args: Record<string, unknown> }> }>(
      'nameless://ai-tool-calls',
      (event) => {
        if (event.payload.request_id === requestId) params.onToolCalls?.(event.payload.toolCalls);
      },
    );
    try {
      const fullText = await invoke<string>('stream_ai_chat', {
        request: {
          request_id: requestId,
          provider: params.provider,
          model: params.model,
          messages: params.messages,
          temperature: params.temperature,
          timeout_seconds: params.timeoutSeconds,
          max_retries: params.maxRetries,
          fallback_to_ollama: params.fallbackToOllama,
          ollama_model: params.ollamaModel,
          ollama_base_url: 'http://127.0.0.1:11434',
          tools: params.enableTools ? getOpenAIToolSchemas() : [],
        },
      });
      return { fullText, provider: params.provider, model: params.model };
    } finally {
      unlistenDelta();
      unlistenTools();
    }
  }
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      provider: params.provider,
      model: params.model,
      ollamaModel: params.ollamaModel,
      fallbackToOllama: params.fallbackToOllama,
      messages: params.messages,
      temperature: params.temperature,
      timeoutSeconds: params.timeoutSeconds,
      maxRetries: params.maxRetries,
      enableTools: params.enableTools,
    }),
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => 'AI request failed');
    throw new Error(errText || `HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finalProvider: AIProviderId = params.provider;
  let finalModel = params.model;
  let currentEvent = 'message';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        currentEvent = 'message';
        continue;
      }
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
        continue;
      }
      if (line.startsWith('data:')) {
        const dataStr = line.slice(5).trim();
        if (!dataStr) continue;
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (currentEvent === 'delta') {
          const text = String(payload.content ?? '');
          const prov = (payload.provider as AIProviderId) || finalProvider;
          const mdl = String(payload.model ?? finalModel);
          finalProvider = prov;
          finalModel = mdl;
          fullText += text;
          params.onDelta(text, { provider: prov, model: mdl });
        } else if (currentEvent === 'tool_calls' && Array.isArray(payload.toolCalls)) {
          params.onToolCalls?.(
            payload.toolCalls as Array<{ id: string; name: ToolName; args: Record<string, unknown> }>,
          );
        } else if (currentEvent === 'usage') {
          params.onUsage?.(payload as unknown as TokenUsage);
        } else if (currentEvent === 'error') {
          throw new Error(String(payload.message ?? 'AI provider error'));
        }
      }
    }
  }

  return { fullText, provider: finalProvider, model: finalModel };
}

export async function executeComputerTool(
  toolName: ToolName,
  args: Record<string, unknown>,
  authorizedRoots?: string[],
): Promise<{ ok: boolean; result?: unknown; error?: string; durationMs: number }> {
  const started = performance.now();

  // In native Tauri Windows runtime, delegate directly to Rust system module
  if (isTauriRuntime()) {
    try {
      const result = await invoke<unknown>('execute_native_tool', {
        toolName,
        args,
        authorizedRoots,
      });
      return { ok: true, result, durationMs: Math.round(performance.now() - started) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Math.round(performance.now() - started),
      };
    }
  }

  // Client-side browser Battery Status API enhancement for get_battery_status
  if (toolName === 'get_battery_status' && typeof navigator !== 'undefined' && 'getBattery' in navigator) {
    try {
      const nav = navigator as Navigator & {
        getBattery: () => Promise<{ level: number; charging: boolean; chargingTime: number; dischargingTime: number }>;
      };
      const battery = await nav.getBattery();
      return {
        ok: true,
        result: {
          available: true,
          percent: Math.round(battery.level * 100),
          charging: battery.charging,
          detail: battery.charging ? 'AC Power / Charging' : 'Running on battery',
        },
        durationMs: Math.round(performance.now() - started),
      };
    } catch {
      // fall through to Express handler
    }
  }

  const res = await fetch('/api/tools/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ toolName, args }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    result?: unknown;
    error?: string;
    durationMs?: number;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    result: data.result,
    error: data.error,
    durationMs: data.durationMs ?? Math.round(performance.now() - started),
  };
}

export async function fetchWorkspaceFiles(query = ''): Promise<{
  root: string;
  files: WorkspaceFileEntry[];
}> {
  const res = await fetch(`/api/tools/workspace-files?q=${encodeURIComponent(query)}`);
  if (!res.ok) {
    throw new Error('Unable to load authorized workspace files');
  }
  return (await res.json()) as { root: string; files: WorkspaceFileEntry[] };
}

export async function saveWorkspaceFile(relativePath: string, content: string): Promise<void> {
  const res = await fetch('/api/tools/workspace-files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relativePath, content }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to save file');
  }
}

export async function updateNativeShortcut(accelerator: string): Promise<{ ok: boolean; warning?: string }> {
  const reservedWindowsShortcuts = [
    'Ctrl+Alt+Delete',
    'Ctrl+Shift+Escape',
    'Alt+Tab',
    'Alt+F4',
    'Win+L',
    'Ctrl+C',
    'Ctrl+V',
    'Ctrl+X',
    'Ctrl+Z',
  ];

  if (reservedWindowsShortcuts.some((r) => r.toLowerCase() === accelerator.toLowerCase())) {
    return {
      ok: false,
      warning: `Conflict detected: "${accelerator}" is reserved by Windows or standard clipboard navigation. Choose a combo like Ctrl+Shift+Q or Alt+Space.`,
    };
  }

  if (isTauriRuntime()) {
    try {
      await invoke('update_global_shortcut', { accelerator });
      return { ok: true };
    } catch (err) {
      return { ok: false, warning: err instanceof Error ? err.message : String(err) };
    }
  }

  return { ok: true };
}

export async function toggleNativeOrbWindow(activateVoice = false): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('toggle_orb', { activateVoice });
  }
}

export async function hideNativeOrbWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('hide_orb');
  }
}

export async function openNativeSettingsWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_settings_window');
  }
}

export async function quitNativeApp(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('quit_app');
  }
}

export async function setNativeAutostart(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) {
    return await invoke<boolean>('set_autostart_enabled', { enabled });
  }
  return enabled;
}

export async function setNativeDesktopPreferences(
  minimizeToTray: boolean,
  activateVoiceOnSummon: boolean,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('set_desktop_preferences', { minimizeToTray, activateVoiceOnSummon });
  }
}

export async function notifyDesktop(title: string, body: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('send_native_notification', { title, body }).catch(() => {});
    return;
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

export async function loadServerState(): Promise<Record<string, unknown>> {
  try {
    const res = await fetch('/api/storage/state');
    if (!res.ok) return {};
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function saveServerState(state: Record<string, unknown>): Promise<void> {
  try {
    await fetch('/api/storage/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
  } catch {
    // non-fatal offline fallback; localStorage remains in sync
  }
}
