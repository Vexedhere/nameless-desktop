import React, { useEffect, useState } from 'react';
import {
  Check,
  Cpu,
  Eye,
  Keyboard,
  Mic,
  Monitor,
  RotateCcw,
  Shield,
  Volume2,
  X,
} from 'lucide-react';
import {
  fetchAvailableModels,
  fetchProviderStatus,
  removeOpenRouterKey,
  saveOpenRouterKey,
  testOpenRouterKey,
  setNativeAutostart,
  setNativeDesktopPreferences,
  updateNativeShortcut,
} from '../../services/bridge.ts';
import { THEME_CATALOG } from '../../services/themes.ts';
import { TOOL_CATALOG } from '../../services/toolCatalog.ts';
import {
  getAvailableVoices,
  listAudioInputDevices,
  voiceEngine,
} from '../../services/voiceEngine.ts';
import { useAppStore } from '../../stores/useAppStore.ts';
import type { OrbSize } from '../../types/index.ts';

interface MinimalSettingsWindowProps {
  standalone?: boolean;
  onClose?: () => void;
}

type SettingsTab = 'voice' | 'ai' | 'shortcut' | 'appearance' | 'privacy';

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'voice', label: 'Voice & Mic', icon: Mic },
  { id: 'ai', label: 'OpenRouter & Models', icon: Cpu },
  { id: 'shortcut', label: 'Hotkey & Startup', icon: Keyboard },
  { id: 'appearance', label: 'Orb & Theme', icon: Monitor },
  { id: 'privacy', label: 'Permissions', icon: Shield },
];

export const MinimalSettingsWindow: React.FC<MinimalSettingsWindowProps> = ({
  standalone = false,
  onClose,
}) => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const setProviderStatus = useAppStore((s) => s.setProviderStatus);
  const availableModels = useAppStore((s) => s.availableModels);
  const awayReports = useAppStore((s) => s.awayReports);

  const [tab, setTab] = useState<SettingsTab>('voice');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [recordingKey, setRecordingKey] = useState(false);
  const [shortcutMsg, setShortcutMsg] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);

  useEffect(() => {
    const syncVoices = () => setVoices(getAvailableVoices());
    syncVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = syncVoices;
    }
    void listAudioInputDevices().then(setMics);
  }, []);

  const handleShortcutRecord = async (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!recordingKey) return;
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

    const parts: string[] = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.shiftKey) parts.push('Shift');
    if (e.altKey) parts.push('Alt');
    if (e.metaKey) parts.push('Meta');

    if (parts.length === 0) {
      setShortcutMsg('Include at least one modifier key (Ctrl, Shift, or Alt).');
      return;
    }

    const keyName = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    parts.push(keyName);
    const accel = parts.join('+');
    setRecordingKey(false);

    const check = await updateNativeShortcut(accel);
    if (!check.ok) {
      updateSettings((p) => ({
        ...p,
        shortcut: { ...p.shortcut, conflictWarning: check.warning || 'Shortcut conflict.' },
      }));
      setShortcutMsg(check.warning || 'Shortcut conflict detected.');
      return;
    }

    updateSettings((p) => ({
      ...p,
      shortcut: { ...p.shortcut, accelerator: accel, conflictWarning: null },
    }));
    setShortcutMsg(`Global shortcut set to ${accel}.`);
  };

  const handleTestVoice = () => {
    voiceEngine.cancelSpeech();
    voiceEngine.speak('Nameless voice engine is ready.', {
      voiceName: settings.voice.voiceName,
      rate: settings.voice.rate,
      pitch: settings.voice.pitch,
    });
  };

  const content = (
    <div
      className={`flex flex-col overflow-hidden bg-[var(--bg-surface)] text-[var(--text-primary)] ${
        standalone
          ? 'h-screen w-screen'
          : 'h-[560px] w-full max-w-[700px] rounded-2xl border border-[var(--border-strong)] shadow-[0_28px_80px_rgba(0,0,0,0.75)]'
      }`}
    >
      {/* Minimal Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-display text-sm font-semibold text-[var(--text-primary)]">
            {settings.desktop.assistantName || 'Nameless'} Settings
          </span>
          <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
          <span className="text-[var(--text-muted)]">Nameless Labs v0.1.0</span>
        </div>
        {!standalone && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Horizontal Compact Section Switcher */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Settings Content Area */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {tab === 'voice' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Text-to-Speech Voice
                </label>
                <select
                  value={settings.voice.voiceName}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, voiceName: e.target.value },
                    }))
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="">System Default Voice</option>
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Microphone Input
                </label>
                <select
                  value={settings.voice.microphoneDeviceId}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, microphoneDeviceId: e.target.value },
                    }))
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="">Default System Microphone</option>
                  {mics.map((m, i) => (
                    <option key={m.deviceId || i} value={m.deviceId}>
                      {m.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                  <span>Speech Speed</span>
                  <span className="font-mono tabular-nums">{settings.voice.rate.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.8}
                  step={0.05}
                  value={settings.voice.rate}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, rate: Number(e.target.value) },
                    }))
                  }
                  className="mt-2 w-full accent-[var(--accent)]"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleTestVoice}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Test Voice
                </button>
              </div>
            </div>

            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
              <label className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settings.voice.autoSpeakResponses}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, autoSpeakResponses: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Speak AI responses automatically</span>
              </label>

              <label className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settings.voice.continuousListening}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, continuousListening: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Continuous listening mode</span>
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={settings.voice.wakePhraseEnabled}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        voice: { ...p.voice, wakePhraseEnabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 rounded"
                  />
                  <span>Wake phrase:</span>
                </label>
                <input
                  type="text"
                  value={settings.voice.wakePhrase}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      voice: { ...p.voice, wakePhrase: e.target.value },
                    }))
                  }
                  className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[var(--text-primary)]">Your OpenRouter API key</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    Stored in Windows Credential Manager. Never saved in browser storage or sent to Nameless Labs.
                  </div>
                </div>
                <span className={`rounded-full px-2 py-1 text-[10px] ${providerStatus?.openrouter.configured ? 'bg-emerald-500/10 text-emerald-400' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'}`}>
                  {providerStatus?.openrouter.configured ? 'Connected' : 'Not connected'}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="sk-or-v1-…"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-mono text-xs text-[var(--text-primary)]"
                />
                <button type="button" onClick={() => setShowApiKey((v) => !v)} className="rounded-lg border border-[var(--border-strong)] px-3 text-xs text-[var(--text-secondary)]">
                  {showApiKey ? 'Hide' : 'Show'}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={keyBusy || !apiKeyDraft.trim()}
                  onClick={async () => {
                    setKeyBusy(true); setKeyFeedback(null);
                    try {
                      const verified = await testOpenRouterKey(apiKeyDraft.trim());
                      await saveOpenRouterKey(apiKeyDraft.trim());
                      setApiKeyDraft('');
                      setShowApiKey(false);
                      const status = await fetchProviderStatus();
                      setProviderStatus(status);
                      const models = await fetchAvailableModels();
                      useAppStore.getState().setAvailableModels(models);
                      setKeyFeedback(verified.message + ' Your key is saved securely.');
                    } catch (error) {
                      setKeyFeedback(error instanceof Error ? error.message : 'Could not save this key.');
                    } finally { setKeyBusy(false); }
                  }}
                  className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {keyBusy ? 'Verifying…' : 'Verify & Save'}
                </button>
                <button type="button" onClick={() => void window.open('https://openrouter.ai/keys', '_blank', 'noopener,noreferrer')} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  Get an API key ↗
                </button>
                {providerStatus?.openrouter.configured && (
                  <button
                    type="button"
                    disabled={keyBusy}
                    onClick={async () => {
                      setKeyBusy(true); setKeyFeedback(null);
                      try {
                        await removeOpenRouterKey();
                        setProviderStatus(await fetchProviderStatus());
                        setKeyFeedback('OpenRouter key removed from Windows Credential Manager.');
                      } catch (error) {
                        setKeyFeedback(error instanceof Error ? error.message : 'Could not remove key.');
                      } finally { setKeyBusy(false); }
                    }}
                    className="rounded-lg border border-red-500/30 px-3 py-2 text-xs text-red-400 disabled:opacity-40"
                  >
                    Remove key
                  </button>
                )}
              </div>
              {keyFeedback && <p role="status" className="text-[11px] text-[var(--text-secondary)]">{keyFeedback}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  OpenRouter Model
                </label>
                <select
                  value={settings.ai.openrouterModel}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      ai: { ...p.ai, provider: 'openrouter', openrouterModel: e.target.value },
                    }))
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)]"
                >
                  {(availableModels.openrouter.length > 0
                    ? availableModels.openrouter
                    : [
                        { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openrouter' as const },
                        { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', provider: 'openrouter' as const },
                        { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B', provider: 'openrouter' as const },
                      ]
                  ).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Custom OpenRouter Model ID
                </label>
                <input
                  type="text"
                  value={settings.ai.customModelId}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      ai: { ...p.ai, customModelId: e.target.value },
                    }))
                  }
                  placeholder="Optional custom model slug"
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
              <label className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={settings.ai.fallbackToOllama}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      ai: { ...p.ai, fallbackToOllama: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Fallback to local Ollama if OpenRouter is unavailable</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Ollama Local Model
                </label>
                <input
                  type="text"
                  value={settings.ai.ollamaModel}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      ai: { ...p.ai, ollamaModel: e.target.value },
                    }))
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>
          </div>
        )}

        {tab === 'shortcut' && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Global Summon / Hide Shortcut
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setRecordingKey(true);
                    setShortcutMsg('Press modifier + key combination...');
                  }}
                  onKeyDown={handleShortcutRecord}
                  className={`h-10 min-w-[180px] rounded-xl border px-4 font-mono text-xs font-medium ${
                    recordingKey
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)]'
                  }`}
                >
                  {recordingKey ? 'Press keys...' : settings.shortcut.accelerator}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await updateNativeShortcut('Ctrl+Shift+Q');
                    updateSettings((p) => ({
                      ...p,
                      shortcut: { ...p.shortcut, accelerator: 'Ctrl+Shift+Q', conflictWarning: null },
                    }));
                    setShortcutMsg('Restored default Ctrl+Shift+Q.');
                  }}
                  className="h-10 rounded-xl border border-[var(--border-subtle)] px-3.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Reset Default
                </button>
              </div>
              {(shortcutMsg || settings.shortcut.conflictWarning) && (
                <p className="mt-2 text-xs text-[var(--text-secondary)]">
                  {settings.shortcut.conflictWarning || shortcutMsg}
                </p>
              )}
            </div>

            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
              <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Activate voice immediately when summoned</span>
                <input
                  type="checkbox"
                  checked={settings.shortcut.activateVoiceOnSummon}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateSettings((p) => ({
                      ...p,
                      shortcut: { ...p.shortcut, activateVoiceOnSummon: checked },
                    }));
                    void setNativeDesktopPreferences(settings.desktop.minimizeToTray, checked);
                  }}
                  className="h-4 w-4 rounded"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Start with Windows (background system tray)</span>
                <input
                  type="checkbox"
                  checked={settings.desktop.startWithWindows}
                  onChange={async (e) => {
                    const enabled = await setNativeAutostart(e.target.checked);
                    updateSettings((p) => ({
                      ...p,
                      desktop: { ...p.desktop, startWithWindows: enabled },
                    }));
                  }}
                  className="h-4 w-4 rounded"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Keep running in Windows background tray when hidden</span>
                <input
                  type="checkbox"
                  checked={settings.desktop.minimizeToTray}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateSettings((p) => ({
                      ...p,
                      desktop: { ...p.desktop, minimizeToTray: checked },
                    }));
                    void setNativeDesktopPreferences(checked, settings.shortcut.activateVoiceOnSummon);
                  }}
                  className="h-4 w-4 rounded"
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'appearance' && (
          <div className="space-y-5">
            {/* Assistant Identity */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Your AI&apos;s Name
                </label>
                <input
                  type="text"
                  value={settings.desktop.assistantName}
                  onChange={(e) => {
                    const val = e.target.value.slice(0, 28);
                    updateSettings((p) => ({
                      ...p,
                      desktop: { ...p.desktop, assistantName: val },
                      voice: { ...p.voice, wakePhrase: `Hey ${val.trim() || 'Nameless'}` },
                    }));
                  }}
                  placeholder="Nameless"
                  className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    updateSettings((p) => ({
                      ...p,
                      desktop: { ...p.desktop, onboardingCompleted: false },
                    }));
                    onClose?.();
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Re-run Welcome Setup
                </button>
              </div>
            </div>

            {/* 10 Curated Desktop Themes */}
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Surface Theme ({THEME_CATALOG.length} finishes)
                </label>
                <span className="text-[11px] text-[var(--text-muted)]">Applies live</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {THEME_CATALOG.map((t) => {
                  const selected = settings.desktop.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        updateSettings((p) => ({
                          ...p,
                          desktop: { ...p.desktop, theme: t.id },
                        }))
                      }
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                          <span className="truncate">{t.name}</span>
                          {selected && <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                        </div>
                        <div className="truncate text-[10px] text-[var(--text-muted)]">
                          {t.tagline}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/15"
                          style={{ backgroundColor: t.canvasHex }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/15"
                          style={{ backgroundColor: t.accentHex }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Away Monitor Preference */}
            <label className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <Eye className="h-4 w-4 text-[var(--accent)]" />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    Away Mode PC Monitoring
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {awayReports.length} saved away session report
                    {awayReports.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.desktop.awayMonitorEnabled}
                onChange={(e) =>
                  updateSettings((p) => ({
                    ...p,
                    desktop: { ...p.desktop, awayMonitorEnabled: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded"
              />
            </label>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Floating Orb Size
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['compact', 'standard', 'large'] as OrbSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() =>
                      updateSettings((p) => ({
                        ...p,
                        desktop: { ...p.desktop, orbSize: sz },
                      }))
                    }
                    className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize ${
                      settings.desktop.orbSize === sz
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Orb Glow Intensity
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(['subtle', 'balanced'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() =>
                      updateSettings((p) => ({
                        ...p,
                        desktop: { ...p.desktop, accentIntensity: level },
                      }))
                    }
                    className={`rounded-xl border px-3 py-2 text-xs font-medium capitalize ${
                      settings.desktop.accentIntensity === level
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'privacy' && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Sensitive Windows actions always ask for confirmation before running. Arbitrary shell execution is disabled, and file access is confined to{' '}
              <span className="font-mono text-[var(--text-primary)]">
                {providerStatus?.authorizedRoot || './nameless-workspace'}
              </span>
              .
            </p>
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)]">
              {TOOL_CATALOG.map((tool) => {
                const override = settings.privacy.toolApprovalOverrides[tool.name];
                const effective =
                  override !== undefined
                    ? override
                    : tool.risk === 'sensitive'
                      ? settings.privacy.requireApprovalForSensitive
                      : tool.risk === 'elevated'
                        ? settings.privacy.requireApprovalForElevated
                        : tool.defaultRequireApproval;
                return (
                  <label
                    key={tool.name}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">{tool.label}</div>
                      <div className="text-[11px] capitalize text-[var(--text-muted)]">
                        {tool.risk} risk
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={effective}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          privacy: {
                            ...p.privacy,
                            toolApprovalOverrides: {
                              ...p.privacy.toolApprovalOverrides,
                              [tool.name]: e.target.checked,
                            },
                          },
                        }))
                      }
                      className="h-4 w-4 rounded"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (standalone) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {content}
    </div>
  );
};
