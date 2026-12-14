import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  KeyRound,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Volume2,
  UserRound,
} from 'lucide-react';
import { fetchProviderStatus, fetchAvailableModels, saveOpenRouterKey, testOpenRouterKey, testSavedOpenRouterConnection } from '../../services/bridge.ts';
import { THEME_CATALOG } from '../../services/themes.ts';
import { getAvailableVoices, voiceEngine } from '../../services/voiceEngine.ts';
import { useAppStore } from '../../stores/useAppStore.ts';

const NAME_SUGGESTIONS = ['Nameless', 'Nova', 'Atlas', 'Echo', 'Aria', 'Orion'];

const TOTAL_STEPS = 5;

export const FirstRunSetupWizard: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const setProviderStatus = useAppStore((s) => s.setProviderStatus);
  const setUserProfile = useAppStore((s) => s.setUserProfile);
  const userProfile = useAppStore((s) => s.userProfile);
  const availableModels = useAppStore((s) => s.availableModels);

  const [step, setStep] = useState(0);
  const [checkingKey, setCheckingKey] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [aiNameDraft, setAiNameDraft] = useState(settings.desktop.assistantName || 'Nameless');
  const [profileNameDraft, setProfileNameDraft] = useState(userProfile.displayName === 'Local Guest' ? '' : userProfile.displayName);
  const [profileEmailDraft, setProfileEmailDraft] = useState(userProfile.email === 'guest@local.device' ? '' : userProfile.email);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    const syncVoices = () => setVoices(getAvailableVoices());
    syncVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = syncVoices;
    }
  }, []);

  const handleVerifyConnection = async () => {
    setCheckingKey(true);
    setVerifyFeedback(null);
    try {
      const status = await fetchProviderStatus();
      setProviderStatus(status);
      if (status.openrouter.configured) {
        const result = await testSavedOpenRouterConnection();
        setVerifyFeedback(result.message);
      } else if (status.ollama.reachable) {
        setVerifyFeedback('OpenRouter key not detected. Local Ollama is online and ready as an optional provider.');
      } else {
        setVerifyFeedback('No AI provider is connected yet. Add and verify your OpenRouter key above to enable cloud AI.');
      }
    } catch (error) {
      setVerifyFeedback(error instanceof Error ? error.message : 'Connection test failed. Check your internet and API key.');
    } finally {
      setCheckingKey(false);
    }
  };

  const applyAssistantName = (raw: string) => {
    const cleaned = raw.trim().slice(0, 28) || 'Nameless';
    setAiNameDraft(raw.slice(0, 28));
    updateSettings((p) => ({
      ...p,
      desktop: { ...p.desktop, assistantName: cleaned },
      voice: { ...p.voice, wakePhrase: `Hey ${cleaned}` },
      ai: {
        ...p.ai,
        systemPersonality: p.ai.systemPersonality.replace(/^You are [^,]+,/, `You are ${cleaned},`),
      },
    }));
  };

  const handleTestVoice = () => {
    const name = aiNameDraft.trim() || 'Nameless';
    voiceEngine.cancelSpeech();
    voiceEngine.speak(`Hello. I am ${name}, your desktop voice assistant.`, {
      voiceName: settings.voice.voiceName,
      rate: settings.voice.rate,
      pitch: settings.voice.pitch,
    });
  };

  const handleFinishSetup = () => {
    const finalName = aiNameDraft.trim().slice(0, 28) || 'Nameless';
    const profileName = profileNameDraft.trim().slice(0, 48) || 'Local User';
    const profileEmail = profileEmailDraft.trim().slice(0, 120) || 'guest@local.device';
    setUserProfile({
      id: userProfile.id === 'local_guest' ? `local_${crypto.randomUUID()}` : userProfile.id,
      email: profileEmail,
      displayName: profileName,
      mode: 'guest',
    });
    updateSettings((p) => ({
      ...p,
      desktop: {
        ...p.desktop,
        assistantName: finalName,
        onboardingCompleted: true,
      },
      voice: {
        ...p.voice,
        wakePhrase: p.voice.wakePhrase.trim() || `Hey ${finalName}`,
      },
    }));
  };

  const openrouterModels =
    availableModels.openrouter.length > 0
      ? availableModels.openrouter
      : [
          { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openrouter' as const },
          {
            id: 'anthropic/claude-3.5-sonnet',
            name: 'Claude 3.5 Sonnet',
            provider: 'openrouter' as const,
          },
          {
            id: 'meta-llama/llama-3.3-70b-instruct',
            name: 'Llama 3.3 70B',
            provider: 'openrouter' as const,
          },
        ];

  const openRouterConfigured = Boolean(providerStatus?.openrouter.configured);
  const ollamaOnline = Boolean(providerStatus?.ollama.reachable);
  const displayName = aiNameDraft.trim() || 'Nameless';

  return (
    <div className="setup-atmosphere fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--bg-canvas)]/95 p-5 backdrop-blur-2xl sm:p-8">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="setup-shell flex h-[min(820px,92vh)] w-full max-w-[1040px] flex-col overflow-hidden rounded-[30px] border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 text-[var(--text-primary)] backdrop-blur-2xl"
        style={{ boxShadow: '0 32px 96px var(--orb-shadow)' }}
      >
        {/* Top Precision Step Progress Bar */}
        <div className="border-b border-[var(--border-subtle)] px-7 pt-6 pb-5 sm:px-9">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span className="font-mono tracking-[0.12em] uppercase">Nameless Desktop Setup</span>
            <span className="font-mono tabular-nums">
              {step + 1} / {TOTAL_STEPS}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
              <div
                key={idx}
                className={`h-1 rounded-full transition-colors duration-300 ${
                  idx <= step ? 'bg-[var(--accent)]' : 'bg-[var(--border-subtle)]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Step Stage */}
        <div className="flex-1 overflow-y-auto px-7 py-7 sm:px-12 sm:py-10">
          <AnimatePresence mode="wait">
            {step === 0 && (
              <motion.div
                key="step-openrouter"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div>
                    <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      Connect OpenRouter AI
                    </h1>
                    <p className="text-xs text-[var(--text-secondary)]">
                      One-time verification — your key is saved securely on this Windows PC.
                    </p>
                  </div>
                </div>

                <div className="space-y-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-input)] p-4">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">Paste your OpenRouter API key</label>
                  <input
                    type="password"
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="sk-or-v1-…"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-mono text-xs text-[var(--text-primary)]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingKey || !apiKeyDraft.trim()}
                      onClick={async () => {
                        setSavingKey(true); setVerifyFeedback(null);
                        try {
                          const verified = await testOpenRouterKey(apiKeyDraft.trim());
                          await saveOpenRouterKey(apiKeyDraft.trim());
                          setApiKeyDraft('');
                          setProviderStatus(await fetchProviderStatus());
                          const models = await fetchAvailableModels();
                          useAppStore.getState().setAvailableModels(models);
                          setVerifyFeedback(verified.message + ' Key saved securely on this PC.');
                        } catch (error) {
                          setVerifyFeedback(error instanceof Error ? error.message : 'Could not verify this key.');
                        } finally { setSavingKey(false); }
                      }}
                      className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      {savingKey ? 'Verifying…' : 'Verify & save key'}
                    </button>
                    <button type="button" onClick={() => void window.open('https://openrouter.ai/keys', '_blank', 'noopener,noreferrer')} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                      Get a key ↗
                    </button>
                  </div>
                </div>

                {/* Live Server-Side Credential Status */}
                <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-input)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                        {openRouterConfigured ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                        )}
                        <span>
                          {openRouterConfigured
                            ? 'OpenRouter Key Saved'
                            : 'OpenRouter Key Required for Cloud AI'}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {openRouterConfigured
                          ? 'Your key is stored in Windows Credential Manager. Select Verify to test the live OpenRouter connection.'
                          : 'Paste your own key above and verify it. Nameless stores it securely in Windows Credential Manager.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleVerifyConnection()}
                      disabled={checkingKey}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingKey ? 'animate-spin' : ''}`} />
                      Verify
                    </button>
                  </div>

                  {verifyFeedback && (
                    <p className="mt-3 border-t border-[var(--border-subtle)] pt-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {verifyFeedback}
                    </p>
                  )}
                </div>

                {/* Model & Provider Selection */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      AI Provider
                    </label>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateSettings((p) => ({
                            ...p,
                            ai: { ...p.ai, provider: 'openrouter' },
                          }))
                        }
                        className={`h-9 rounded-xl border text-xs font-medium transition-colors ${
                          settings.ai.provider === 'openrouter'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                        }`}
                      >
                        OpenRouter
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSettings((p) => ({
                            ...p,
                            ai: { ...p.ai, provider: 'ollama' },
                          }))
                        }
                        className={`h-9 rounded-xl border text-xs font-medium transition-colors ${
                          settings.ai.provider === 'ollama'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Ollama {ollamaOnline ? '(Live)' : '(Local)'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Default Model
                    </label>
                    <select
                      value={settings.ai.openrouterModel}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          ai: { ...p.ai, openrouterModel: e.target.value },
                        }))
                      }
                      className="mt-1.5 h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      {openrouterModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 1 && (
              <motion.div
                key="step-name"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      Name Your AI
                    </h1>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Give your voice companion an identity and custom wake phrase.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Assistant Name
                  </label>
                  <input
                    type="text"
                    value={aiNameDraft}
                    onChange={(e) => applyAssistantName(e.target.value)}
                    placeholder="Enter a name (e.g., Nova, Atlas, Nameless)"
                    className="mt-2 h-11 w-full rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-4 font-display text-base font-medium text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>Wake phrase updates automatically:</span>
                    <span className="font-mono text-[var(--text-primary)]">
                      &ldquo;Hey {displayName}&rdquo;
                    </span>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-[var(--text-secondary)]">
                    Quick Suggestions
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {NAME_SUGGESTIONS.map((name) => {
                      const active = displayName.toLowerCase() === name.toLowerCase();
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => applyAssistantName(name)}
                          className={`h-9 rounded-xl border text-xs font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-theme"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                    <Palette className="h-5 w-5" />
                  </div>
                  <div>
                    <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      Choose Your Finish
                    </h1>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Pick from 10 curated dark and light themes — previews live immediately.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {THEME_CATALOG.map((themeItem) => {
                    const selected = settings.desktop.theme === themeItem.id;
                    return (
                      <button
                        key={themeItem.id}
                        type="button"
                        onClick={() =>
                          updateSettings((p) => ({
                            ...p,
                            desktop: { ...p.desktop, theme: themeItem.id },
                          }))
                        }
                        className={`flex items-center justify-between gap-2.5 rounded-2xl border p-3 text-left transition-all ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                            <span className="truncate">{themeItem.name}</span>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                            {themeItem.tagline}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span
                            className="h-4 w-4 rounded-full border border-white/15"
                            style={{ backgroundColor: themeItem.canvasHex }}
                          />
                          <span
                            className="h-4 w-4 rounded-full border border-white/15"
                            style={{ backgroundColor: themeItem.accentHex }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}


            {step === 3 && (
              <motion.div
                key="step-profile"
                initial={{ opacity: 0, x: 18, filter: 'blur(8px)' }}
                animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, x: -18, filter: 'blur(8px)' }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                className="mx-auto flex max-w-2xl flex-col justify-center space-y-7 py-5"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--accent-soft)] text-[var(--accent)]">
                    <UserRound className="h-6 w-6" />
                  </div>
                  <div>
                    <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                      Create your desktop profile
                    </h1>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      Set up the person using this Windows account. Your profile stays on this PC.
                    </p>
                  </div>
                </div>
                <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-input)] p-6 sm:p-8">
                  <div className="mb-6 flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-display text-2xl font-semibold text-[var(--text-primary)]">
                      {(profileNameDraft.trim() || 'U').slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="font-display text-lg font-semibold">{profileNameDraft.trim() || 'Your profile'}</div>
                      <div className="text-xs text-[var(--text-muted)]">Local desktop profile · No account required</div>
                    </div>
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="block space-y-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">Your name</span>
                      <input value={profileNameDraft} onChange={(e) => setProfileNameDraft(e.target.value.slice(0, 48))} placeholder="e.g. Chethan" autoComplete="name" className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--accent)]" />
                    </label>
                    <label className="block space-y-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">Email (optional)</span>
                      <input type="email" value={profileEmailDraft} onChange={(e) => setProfileEmailDraft(e.target.value.slice(0, 120))} placeholder="you@example.com" autoComplete="email" className="h-12 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--accent)]" />
                    </label>
                  </div>
                  <p className="mt-5 text-xs leading-relaxed text-[var(--text-muted)]">
                    This creates a local profile only. It does not create a Nameless Labs cloud account or upload your details.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ['Personal settings', 'Keep your voice, theme and shortcuts together.'],
                    ['Private by default', 'Profile details remain on this device.'],
                    ['Multiple Windows users', 'Each Windows account has its own local profile.'],
                  ].map(([title, body]) => (
                    <div key={title} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-4">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">{title}</div>
                      <div className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">{body}</div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="step-ready"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      Voice, Automation &amp; Away Mode
                    </h1>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Fine-tune {displayName}&apos;s voice and enable Away PC monitoring.
                    </p>
                  </div>
                </div>

                {/* Voice Picker + Test */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Voice Output
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={settings.voice.voiceName}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          voice: { ...p.voice, voiceName: e.target.value },
                        }))
                      }
                      className="h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="">System Default Voice</option>
                      {voices.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleTestVoice}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Test
                    </button>
                  </div>
                </div>

                {/* Away Monitor Opt-In */}
                <label className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <Eye className="h-4 w-4 text-[var(--accent)]" />
                      <span>Away Mode PC Monitoring</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      When you say &ldquo;I&apos;m stepping away&rdquo; or toggle Away Mode,{' '}
                      {displayName} tracks CPU/memory spikes, focus changes, and workspace file changes, then briefs you on return.
                    </p>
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
                    className="mt-0.5 h-4 w-4 shrink-0 rounded"
                  />
                </label>

                {/* Ready Capability Summary */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4 text-xs text-[var(--text-secondary)] space-y-1.5">
                  <div className="font-medium text-[var(--text-primary)]">
                    Try saying once {displayName} launches:
                  </div>
                  <div>&ldquo;Open Chrome and YouTube and search for MacBook&rdquo;</div>
                  <div>&ldquo;I&apos;m stepping away, monitor my PC&rdquo;</div>
                  <div>
                    Press <span className="font-mono text-[var(--text-primary)]">{settings.shortcut.accelerator}</span> anytime to summon or hide the orb.
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-6 py-4">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Saved automatically for this profile
            </span>
          )}

          {step < TOTAL_STEPS - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--btn-primary-bg)] px-4 text-xs font-medium text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)]"
            >
              Continue
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinishSetup}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--btn-primary-bg)] px-5 text-xs font-semibold text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)]"
            >
              Meet {displayName}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
