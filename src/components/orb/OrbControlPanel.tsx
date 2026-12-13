import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  Camera,
  Captions,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  History,
  Mic,
  MicOff,
  Power,
  Send,
  Settings,
  Shield,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { THEME_CATALOG } from '../../services/themes.ts';
import { TOOL_CATALOG } from '../../services/toolCatalog.ts';
import { getAvailableVoices, voiceEngine } from '../../services/voiceEngine.ts';
import { useAppStore } from '../../stores/useAppStore.ts';
import type { ToolName } from '../../types/index.ts';

interface OrbControlPanelProps {
  onToggleMic: () => void;
  onSendDirective: (text: string) => Promise<void>;
  onInvokeTool: (toolName: ToolName, args: Record<string, unknown>) => Promise<void>;
  onStartAwayMonitor: () => Promise<void>;
  onStopAwayMonitor: () => Promise<void>;
  onOpenSettings: () => void;
  onExitOrb: () => void;
}

type SubDrawer = 'none' | 'commands' | 'permissions';

export const OrbControlPanel: React.FC<OrbControlPanelProps> = ({
  onToggleMic,
  onSendDirective,
  onInvokeTool,
  onStartAwayMonitor,
  onStopAwayMonitor,
  onOpenSettings,
  onExitOrb,
}) => {
  const orbState = useAppStore((s) => s.orbState);
  const awayModeActive = useAppStore((s) => s.awayModeActive);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const availableModels = useAppStore((s) => s.availableModels);
  const auditHistory = useAppStore((s) => s.auditHistory);
  const conversations = useAppStore((s) => s.conversations);
  const activeConversationId = useAppStore((s) => s.activeConversationId);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [subDrawer, setSubDrawer] = useState<SubDrawer>('none');
  const [quickCommand, setQuickCommand] = useState('');

  useEffect(() => {
    const sync = () => setVoices(getAvailableVoices());
    sync();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = sync;
    }
  }, []);

  const handleToggleMute = () => {
    const nextMuted = !settings.voice.muted;
    if (nextMuted) {
      voiceEngine.cancelSpeech();
    }
    updateSettings((p) => ({
      ...p,
      voice: { ...p.voice, muted: nextMuted },
    }));
  };

  const handleToggleTranscript = () => {
    updateSettings((p) => ({
      ...p,
      voice: { ...p.voice, showLiveTranscript: !p.voice.showLiveTranscript },
    }));
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickCommand.trim();
    if (!text) return;
    setQuickCommand('');
    await onSendDirective(text);
  };

  const activeConv =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const recentVoicePrompts = (activeConv?.messages ?? [])
    .filter((m) => m.role === 'user')
    .slice(-4)
    .reverse();

  const openrouterModels =
    availableModels.openrouter.length > 0
      ? availableModels.openrouter
      : [
          { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openrouter' as const },
          { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', provider: 'openrouter' as const },
          { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B', provider: 'openrouter' as const },
        ];

  const isListening = orbState === 'listening';

  return (
    <div
      className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4"
      style={{ boxShadow: '0 22px 52px var(--orb-shadow)' }}
    >
      {/* Primary Compact Control Strip */}
      <div className="grid grid-cols-8 gap-1">
        <button
          type="button"
          onClick={onToggleMic}
          title={isListening ? 'Stop microphone' : 'Start microphone'}
          aria-label={isListening ? 'Stop microphone' : 'Start microphone'}
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            isListening
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={handleToggleMute}
          title={settings.voice.muted ? 'Unmute speech output' : 'Mute speech output'}
          aria-label={settings.voice.muted ? 'Unmute speech output' : 'Mute speech output'}
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            settings.voice.muted
              ? 'border-amber-400/50 bg-amber-400/10 text-amber-400'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          {settings.voice.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => void (awayModeActive ? onStopAwayMonitor() : onStartAwayMonitor())}
          title={awayModeActive ? 'Stop Away Monitor & show report' : 'Arm Away Mode PC Monitor'}
          aria-label={awayModeActive ? 'Stop Away Monitor' : 'Arm Away Monitor'}
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            awayModeActive
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          {awayModeActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={handleToggleTranscript}
          title="Toggle live transcript"
          aria-label="Toggle live transcript"
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            settings.voice.showLiveTranscript
              ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Captions className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setSubDrawer((d) => (d === 'commands' ? 'none' : 'commands'))}
          title="Quick actions & themes"
          aria-label="Quick actions and themes"
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            subDrawer === 'commands'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          <History className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setSubDrawer((d) => (d === 'permissions' ? 'none' : 'permissions'))}
          title="Permissions"
          aria-label="Permissions"
          className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
            subDrawer === 'permissions'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Shield className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Open Settings window"
          aria-label="Open Settings window"
          className="flex h-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onExitOrb}
          title="Hide / Exit to tray"
          aria-label="Hide or exit to tray"
          className="flex h-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] transition-colors hover:border-red-500/40 hover:text-red-400"
        >
          <Power className="h-4 w-4" />
        </button>
      </div>

      {/* Compact Voice & Model Selectors */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] font-medium text-[var(--text-muted)]">Voice</label>
          <select
            value={settings.voice.voiceName}
            onChange={(e) =>
              updateSettings((p) => ({
                ...p,
                voice: { ...p.voice, voiceName: e.target.value },
              }))
            }
            className="mt-1 h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="">System Default</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-[var(--text-muted)]">AI Model</label>
          <select
            value={
              settings.ai.provider === 'ollama'
                ? `ollama:${settings.ai.ollamaModel}`
                : settings.ai.openrouterModel
            }
            onChange={(e) => {
              const val = e.target.value;
              if (val.startsWith('ollama:')) {
                updateSettings((p) => ({
                  ...p,
                  ai: { ...p.ai, provider: 'ollama', ollamaModel: val.slice(7) },
                }));
              } else {
                updateSettings((p) => ({
                  ...p,
                  ai: { ...p.ai, provider: 'openrouter', openrouterModel: val, customModelId: '' },
                }));
              }
            }}
            className="mt-1 h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {openrouterModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
            <option value={`ollama:${settings.ai.ollamaModel}`}>
              Ollama ({settings.ai.ollamaModel})
            </option>
          </select>
        </div>
      </div>

      {/* Compact Recent Commands & Quick Windows Actions Sub-Drawer */}
      {subDrawer === 'commands' && (
        <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Quick Windows Tools</span>
            <span className="font-mono tabular-nums">{auditHistory.length} logged</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                void onInvokeTool('open_and_search', {
                  browser: 'chrome',
                  platform: 'youtube',
                  query: 'MacBook',
                })
              }
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
              Chrome → YouTube
            </button>
            <button
              type="button"
              onClick={() => void (awayModeActive ? onStopAwayMonitor() : onStartAwayMonitor())}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
              {awayModeActive ? 'Stop Away Mode' : 'Monitor Away PC'}
            </button>
            <button
              type="button"
              onClick={() => void onInvokeTool('get_system_info', {})}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
              System Info
            </button>
            <button
              type="button"
              onClick={() => void onInvokeTool('get_battery_status', {})}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <BatteryCharging className="h-3.5 w-3.5 text-[var(--accent)]" />
              Battery
            </button>
            <button
              type="button"
              onClick={() =>
                void onInvokeTool('diagnose_windows_error', {
                  symptom: 'General Windows health & error check',
                })
              }
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Wrench className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              Diagnose Error
            </button>
            <button
              type="button"
              onClick={() =>
                void onInvokeTool('take_screenshot', { reason: 'Triggered from orb controls' })
              }
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Camera className="h-3.5 w-3.5 text-amber-400" />
              Screenshot
            </button>
          </div>

          {/* Instant 10-Theme Quick Swatch Row */}
          <div className="pt-1">
            <div className="mb-1.5 text-[10px] text-[var(--text-muted)]">Instant Theme Switch</div>
            <div className="flex items-center justify-between gap-1">
              {THEME_CATALOG.map((t) => {
                const active = settings.desktop.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    title={t.name}
                    aria-label={`Switch theme to ${t.name}`}
                    onClick={() =>
                      updateSettings((p) => ({
                        ...p,
                        desktop: { ...p.desktop, theme: t.id },
                      }))
                    }
                    className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                      active ? 'scale-110 border-[var(--text-primary)]' : 'border-white/15'
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${t.canvasHex} 50%, ${t.accentHex} 50%)`,
                    }}
                  />
                );
              })}
            </div>
          </div>

          {recentVoicePrompts.length > 0 && (
            <div className="space-y-1 pt-1">
              <div className="text-[10px] text-[var(--text-muted)]">Recent Voice Commands</div>
              {recentVoicePrompts.map((cmd) => (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => void onSendDirective(cmd.content)}
                  className="block w-full truncate rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-left text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {cmd.content}
                </button>
              ))}
            </div>
          )}

          {auditHistory.length > 0 && (
            <div className="space-y-1 pt-1">
              <div className="text-[10px] text-[var(--text-muted)]">Recent Executed Actions</div>
              {auditHistory.slice(0, 3).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="truncate text-[var(--text-secondary)]">{entry.summary}</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
                    {entry.status === 'denied' ? 'denied' : entry.status === 'failed' ? 'failed' : 'ok'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compact Permissions Sub-Drawer */}
      {subDrawer === 'permissions' && (
        <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto border-t border-[var(--border-subtle)] pt-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            Require confirmation before running:
          </div>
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
                className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)]"
              >
                <span className="truncate">{tool.label}</span>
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
                  className="h-3.5 w-3.5 rounded"
                />
              </label>
            );
          })}
        </div>
      )}

      {/* Quiet Single-Line Fallback Directive Trigger */}
      <form
        onSubmit={handleQuickSubmit}
        className="mt-3 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3"
      >
        <input
          type="text"
          value={quickCommand}
          onChange={(e) => setQuickCommand(e.target.value)}
          placeholder="Try: Open Chrome & YouTube and search MacBook..."
          className="h-8 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!quickCommand.trim()}
          aria-label="Send command"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
};
