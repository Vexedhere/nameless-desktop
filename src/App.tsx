import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CircleDot } from 'lucide-react';
import { FirstRunSetupWizard } from './components/onboarding/FirstRunSetupWizard.tsx';
import { VoiceOrb } from './components/orb/VoiceOrb.tsx';
import { MinimalSettingsWindow } from './components/settings/MinimalSettingsWindow.tsx';
import { useVoiceAssistant } from './hooks/useVoiceAssistant.ts';
import {
  fetchAvailableModels,
  fetchProviderStatus,
  completeNativeSetupAndShowOrb,
  isNativeSetupComplete,
  hideNativeOrbWindow,
  isTauriRuntime,
  openNativeSettingsWindow,
} from './services/bridge.ts';
import { isLightTheme } from './services/themes.ts';
import { useAppStore } from './stores/useAppStore.ts';

export default function App() {
  const windowMode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('window')
      : null;

  const isStandaloneOrb = windowMode === 'orb';
  const isStandaloneSettings = windowMode === 'settings';

  const hydrate = useAppStore((s) => s.hydrate);
  const hydrated = useAppStore((s) => s.hydrated);
  const orbOpen = useAppStore((s) => s.orbOpen);
  const setOrbOpen = useAppStore((s) => s.setOrbOpen);
  const setProviderStatus = useAppStore((s) => s.setProviderStatus);
  const setAvailableModels = useAppStore((s) => s.setAvailableModels);
  const theme = useAppStore((s) => s.settings.desktop.theme);
  const assistantName = useAppStore((s) => s.settings.desktop.assistantName || 'Nameless');
  const onboardingCompleted = useAppStore((s) => s.settings.desktop.onboardingCompleted);
  const shortcut = useAppStore((s) => s.settings.shortcut.accelerator);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const {
    sendMessage,
    toggleVoiceCapture,
    interruptAll,
    runToolInvocation,
    denyToolInvocation,
    invokeDirectTool,
    startAwayMonitor,
    stopAwayMonitorAndReport,
  } = useVoiceAssistant();

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (isLightTheme(theme)) {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [theme]);

  useEffect(() => {
    if (isStandaloneOrb) {
      document.body.classList.add('orb-window-transparent');
    } else {
      document.body.classList.remove('orb-window-transparent');
    }

    void hydrate();
    void fetchProviderStatus()
      .then(setProviderStatus)
      .catch(() => {});
    void fetchAvailableModels()
      .then(setAvailableModels)
      .catch(() => {});
  }, [hydrate, isStandaloneOrb, setAvailableModels, setProviderStatus]);

  const handleOpenSettings = () => {
    if (isTauriRuntime()) {
      void openNativeSettingsWindow();
    } else {
      setSettingsModalOpen(true);
    }
  };

  const handleExitOrb = () => {
    interruptAll();
    if (isTauriRuntime()) {
      void hideNativeOrbWindow();
    } else {
      setOrbOpen(false);
    }
  };

  useEffect(() => {
    if (!isStandaloneSettings || !hydrated || !onboardingCompleted || !isTauriRuntime()) return;
    let active = true;
    void isNativeSetupComplete()
      .then((completed) => {
        // Only migrate older installs that predate the native startup marker.
        // Normal Settings launches must remain open.
        if (active && !completed) return completeNativeSetupAndShowOrb();
        return undefined;
      })
      .catch((error) => console.error('Could not complete native setup handoff:', error));
    return () => { active = false; };
  }, [isStandaloneSettings, hydrated, onboardingCompleted]);

  useEffect(() => {
    if (!isStandaloneOrb) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'nameless_desktop_state_v1') void hydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isStandaloneOrb, hydrate]);

  // Dedicated Tauri 2 minimal settings window (/?window=settings)
  if (isStandaloneSettings) {
    return (
      <>
        <MinimalSettingsWindow standalone />
        <AnimatePresence>
          {hydrated && !onboardingCompleted && <FirstRunSetupWizard />}
        </AnimatePresence>
      </>
    );
  }

  // Dedicated Tauri 2 transparent always-on-top frameless orb window (/?window=orb)
  if (isStandaloneOrb) {
    if (!hydrated || !onboardingCompleted) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-transparent p-6 text-center text-xs text-slate-400">
          Complete Nameless Desktop setup before launching your assistant.
        </div>
      );
    }
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-transparent">
        <VoiceOrb
          standaloneWindow
          onToggleMic={toggleVoiceCapture}
          onInterrupt={interruptAll}
          onSendDirective={(text) => sendMessage(text)}
          onInvokeTool={invokeDirectTool}
          onApproveTool={(convId, msgId, tc) => void runToolInvocation(convId, msgId, tc, true)}
          onDenyTool={denyToolInvocation}
          onStartAwayMonitor={startAwayMonitor}
          onStopAwayMonitor={stopAwayMonitorAndReport}
          onOpenSettings={handleOpenSettings}
          onExitOrb={handleExitOrb}
        />
      </div>
    );
  }

  if (hydrated && !onboardingCompleted) {
    return <FirstRunSetupWizard />;
  }

  const lightSurface = isLightTheme(theme);

  // Primary Voice-First Orb Stage (no sidebar, no chat interface, no dashboard)
  return (
    <div
      className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      style={{
        backgroundImage: lightSurface
          ? 'radial-gradient(circle at 50% 44%, rgba(2, 132, 199, 0.06) 0%, transparent 55%)'
          : 'radial-gradient(circle at 50% 44%, rgba(148, 163, 184, 0.07) 0%, transparent 52%)',
      }}
    >
      <AnimatePresence mode="wait">
        {orbOpen ? (
          <VoiceOrb
            key="nameless-orb"
            onToggleMic={toggleVoiceCapture}
            onInterrupt={interruptAll}
            onSendDirective={(text) => sendMessage(text)}
            onInvokeTool={invokeDirectTool}
            onApproveTool={(convId, msgId, tc) => void runToolInvocation(convId, msgId, tc, true)}
            onDenyTool={denyToolInvocation}
            onStartAwayMonitor={startAwayMonitor}
            onStopAwayMonitor={stopAwayMonitorAndReport}
            onOpenSettings={handleOpenSettings}
            onExitOrb={handleExitOrb}
          />
        ) : (
          <motion.div
            key="orb-hidden-tray"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="flex flex-col items-center gap-3 text-center"
          >
            <button
              type="button"
              onClick={() => setOrbOpen(true)}
              className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <CircleDot className="h-4 w-4 text-[var(--accent)]" />
              <span>Summon {assistantName}</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{shortcut}</span>
            </button>
            <p className="text-[11px] text-[var(--text-muted)]">
              Running quietly in background · Press {shortcut} anytime
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet minimal watermarkless corner hint when orb is active */}
      {orbOpen && onboardingCompleted && (
        <div className="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 text-[11px] text-[var(--text-muted)]">
          <span className="font-mono">{shortcut}</span> to toggle · Drag orb anywhere ·{' '}
          <span className="font-mono">Esc</span> to hide
        </div>
      )}

      {/* One-Time New-Device Welcome Setup Guide */}
      <AnimatePresence>
        {hydrated && !onboardingCompleted && <FirstRunSetupWizard />}
      </AnimatePresence>

      {/* Separate Minimal Settings Window Overlay */}
      <AnimatePresence>
        {settingsModalOpen && (
          <MinimalSettingsWindow onClose={() => setSettingsModalOpen(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
