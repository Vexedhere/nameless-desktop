import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Mic,
  Square,
  VolumeX,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../../services/bridge.ts';
import { useAppStore } from '../../stores/useAppStore.ts';
import type { OrbSize, OrbState, ToolCallInvocation, ToolName } from '../../types/index.ts';
import { ToolExecutionCard } from '../tools/ToolExecutionCard.tsx';
import { AwayReportCard } from './AwayReportCard.tsx';
import CrystalizedBall from './CrystalizedBall.jsx';
import { OrbControlPanel } from './OrbControlPanel.tsx';

interface VoiceOrbProps {
  standaloneWindow?: boolean;
  onToggleMic: () => void;
  onInterrupt: () => void;
  onSendDirective: (text: string) => Promise<void>;
  onInvokeTool: (toolName: ToolName, args: Record<string, unknown>) => Promise<void>;
  onApproveTool: (conversationId: string, messageId: string, invocation: ToolCallInvocation) => void;
  onDenyTool: (conversationId: string, messageId: string, invocation: ToolCallInvocation) => void;
  onStartAwayMonitor: () => Promise<void>;
  onStopAwayMonitor: () => Promise<void>;
  onOpenSettings: () => void;
  onExitOrb: () => void;
}

const ORB_SIZES: Record<OrbSize, number> = {
  compact: 140,
  standard: 184,
  large: 224,
};

const STATE_LABEL: Record<OrbState, string> = {
  idle: 'Standby',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  executing: 'Executing',
  error: 'Warning',
};

const THINKING_PARTICLES = [
  { angle: 0, duration: 2.6, radiusOffset: 10, size: 4 },
  { angle: 60, duration: 3.1, radiusOffset: 15, size: 3 },
  { angle: 120, duration: 2.3, radiusOffset: 8, size: 4 },
  { angle: 180, duration: 3.5, radiusOffset: 16, size: 2.5 },
  { angle: 240, duration: 2.8, radiusOffset: 11, size: 3.5 },
  { angle: 300, duration: 3.3, radiusOffset: 14, size: 3 },
];

export const VoiceOrb: React.FC<VoiceOrbProps> = ({
  standaloneWindow = false,
  onToggleMic,
  onInterrupt,
  onSendDirective,
  onInvokeTool,
  onApproveTool,
  onDenyTool,
  onStartAwayMonitor,
  onStopAwayMonitor,
  onOpenSettings,
  onExitOrb,
}) => {
  const orbState = useAppStore((s) => s.orbState);
  const orbStatusText = useAppStore((s) => s.orbStatusText);
  const orbError = useAppStore((s) => s.orbError);
  const liveTranscript = useAppStore((s) => s.liveTranscript);
  const audioBands = useAppStore((s) => s.audioBands);
  const audioRms = useAppStore((s) => s.audioRms);
  const activeToolLabel = useAppStore((s) => s.activeToolLabel);
  const awayModeActive = useAppStore((s) => s.awayModeActive);
  const latestAwayReport = useAppStore((s) => s.latestAwayReport);
  const settings = useAppStore((s) => s.settings);
  const conversations = useAppStore((s) => s.conversations);
  const activeConversationId = useAppStore((s) => s.activeConversationId);

  const [controlsOpen, setControlsOpen] = useState(false);
  const [dismissedToolId, setDismissedToolId] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const assistantName = settings.desktop.assistantName || 'Nameless';
  const diameter = ORB_SIZES[settings.desktop.orbSize] ?? 184;
  const glowScale = settings.desktop.accentIntensity === 'subtle' ? 0.65 : 1;
  const crystalColor =
    orbState === 'error' ? '#FB7185' :
    orbState === 'listening' ? '#4AD7FF' :
    orbState === 'speaking' ? '#EAF1FF' :
    orbState === 'executing' ? '#FFC15A' :
    orbState === 'thinking' ? '#A99BFF' : '#5B7CFF';
  const crystalPreset =
    orbState === 'speaking' ? 'eclipse' :
    orbState === 'listening' ? 'aurora' :
    orbState === 'executing' ? 'solar' : 'abyss';

  // Find latest active pending approval, latest completed tool result, and latest spoken reply
  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];

  let pendingApproval: {
    conversationId: string;
    messageId: string;
    invocation: ToolCallInvocation;
  } | null = null;
  let latestCompletedTool: ToolCallInvocation | null = null;
  let latestSpokenReply = '';

  if (activeConversation) {
    for (let i = activeConversation.messages.length - 1; i >= 0; i -= 1) {
      const m = activeConversation.messages[i];
      if (!latestSpokenReply && m.role === 'assistant' && m.content.trim()) {
        latestSpokenReply = m.content.trim();
      }
      if (m.toolCalls && m.toolCalls.length > 0) {
        if (!pendingApproval) {
          const pending = m.toolCalls.find((tc) => tc.status === 'pending_approval');
          if (pending) {
            pendingApproval = {
              conversationId: activeConversation.id,
              messageId: m.id,
              invocation: pending,
            };
          }
        }
        if (!latestCompletedTool) {
          const done = m.toolCalls.find(
            (tc) => tc.status === 'completed' || tc.status === 'failed',
          );
          if (done) {
            latestCompletedTool = done;
          }
        }
      }
      if (pendingApproval && latestSpokenReply && latestCompletedTool) break;
    }
  }

  const showCompletedToolCard =
    !pendingApproval &&
    latestCompletedTool !== null &&
    latestCompletedTool.id !== dismissedToolId;

  const handlePointerDown = async (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return;

    if (standaloneWindow && isTauriRuntime()) {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().startDragging();
      } catch {
        // ignore outside Tauri
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setPos({
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy,
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleOrbClick = () => {
    if (orbState === 'speaking' || orbState === 'thinking') {
      onInterrupt();
    } else {
      onToggleMic();
    }
  };

  const glowColor =
    orbState === 'error'
      ? `rgba(239, 68, 68, ${0.38 * glowScale})`
      : orbState === 'listening'
        ? `rgba(56, 189, 248, ${(0.28 + Math.min(audioRms * 0.6, 0.42)) * glowScale})`
        : orbState === 'speaking'
          ? `rgba(226, 232, 240, ${0.34 * glowScale})`
          : orbState === 'executing'
            ? `rgba(245, 158, 11, ${0.32 * glowScale})`
            : orbState === 'thinking'
              ? `rgba(148, 163, 184, ${0.28 * glowScale})`
              : `rgba(148, 163, 184, ${0.14 * glowScale})`;

  const ringStroke =
    orbState === 'error'
      ? '#EF4444'
      : orbState === 'listening'
        ? '#38BDF8'
        : orbState === 'executing'
          ? '#F59E0B'
          : orbState === 'speaking'
            ? '#E2E8F0'
            : 'rgba(226, 232, 240, 0.22)';

  const svgRadius = diameter / 2 - 4;
  const svgCircumference = 2 * Math.PI * svgRadius;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      style={standaloneWindow ? undefined : { transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative flex flex-col items-center select-none"
    >
      {/* Floating Frameless Orb Stage */}
      <div
        className="relative flex cursor-grab items-center justify-center active:cursor-grabbing"
        style={{ width: diameter + 64, height: diameter + 64 }}
      >
        {/* Speaking state: smooth concentric acoustic wave rings */}
        {orbState === 'speaking' && (
          <>
            <motion.div
              animate={{ scale: [1, 1.38], opacity: [0.45, 0] }}
              transition={{ duration: 1.7, repeat: Infinity, ease: 'easeOut' }}
              style={{ width: diameter, height: diameter }}
              className="pointer-events-none absolute rounded-full border border-[#E2E8F0]/50"
            />
            <motion.div
              animate={{ scale: [1, 1.28], opacity: [0.35, 0] }}
              transition={{ duration: 1.7, delay: 0.55, repeat: Infinity, ease: 'easeOut' }}
              style={{ width: diameter, height: diameter }}
              className="pointer-events-none absolute rounded-full border border-[#38BDF8]/40"
            />
          </>
        )}

        {/* Listening state: audio-reactive radial glow aura */}
        {orbState === 'listening' && (
          <motion.div
            animate={{
              scale: 1.06 + Math.min(audioRms * 0.52, 0.28),
              opacity: 0.45 + Math.min(audioRms * 0.55, 0.45),
            }}
            transition={{ duration: 0.08 }}
            style={{
              width: diameter + 14,
              height: diameter + 14,
              background:
                'radial-gradient(circle, rgba(56,189,248,0.22) 0%, rgba(56,189,248,0.04) 60%, transparent 75%)',
            }}
            className="pointer-events-none absolute rounded-full"
          />
        )}

        {/* Thinking state: counter-rotating rings + orbiting particles */}
        {orbState === 'thinking' && (
          <>
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 2.6, repeat: Infinity, ease: 'linear' }}
              style={{ width: diameter + 16, height: diameter + 16 }}
              className="pointer-events-none absolute rounded-full border border-transparent border-t-[#E2E8F0]/80 border-r-[#38BDF8]/45"
            />
            <motion.div
              animate={{ rotate: -360 }}
              transition={{ duration: 4.1, repeat: Infinity, ease: 'linear' }}
              style={{ width: diameter + 28, height: diameter + 28 }}
              className="pointer-events-none absolute rounded-full border border-transparent border-b-white/35 border-l-white/15"
            />
            {THINKING_PARTICLES.map((p, idx) => (
              <motion.div
                key={idx}
                initial={{ rotate: p.angle }}
                animate={{ rotate: p.angle + 360 }}
                transition={{ duration: p.duration, repeat: Infinity, ease: 'linear' }}
                style={{
                  width: diameter + p.radiusOffset * 2,
                  height: diameter + p.radiusOffset * 2,
                }}
                className="pointer-events-none absolute"
              >
                <span
                  style={{ width: p.size, height: p.size }}
                  className="block -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E2E8F0] shadow-[0_0_8px_rgba(226,232,240,0.9)] ml-1/2"
                />
              </motion.div>
            ))}
          </>
        )}

        {/* Executing state: calibrated animated SVG progress arc */}
        {orbState === 'executing' && (
          <svg
            width={diameter + 18}
            height={diameter + 18}
            viewBox={`0 0 ${diameter + 18} ${diameter + 18}`}
            className="pointer-events-none absolute -rotate-90"
          >
            <circle
              cx={(diameter + 18) / 2}
              cy={(diameter + 18) / 2}
              r={svgRadius + 6}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="2"
            />
            <motion.circle
              cx={(diameter + 18) / 2}
              cy={(diameter + 18) / 2}
              r={svgRadius + 6}
              fill="none"
              stroke="#F59E0B"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={svgCircumference}
              animate={{
                strokeDashoffset: [svgCircumference * 0.78, svgCircumference * 0.2, svgCircumference * 0.78],
              }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            />
          </svg>
        )}

        {/* Error state: crisp subtle crimson warning ring */}
        {orbState === 'error' && (
          <motion.div
            animate={{ scale: [1, 1.07, 1], opacity: [0.7, 1, 0.7] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
            style={{ width: diameter + 12, height: diameter + 12 }}
            className="pointer-events-none absolute rounded-full border border-red-500/75"
          />
        )}

        {/* Primary interactive CrystalizedBall shader orb */}
        <motion.button
          type="button"
          onClick={handleOrbClick}
          animate={
            orbState === 'idle'
              ? { scale: [1, 1.025, 1] }
              : orbState === 'listening'
                ? { scale: 1 + Math.min(audioRms * 0.16, 0.08) }
                : orbState === 'speaking'
                  ? { scale: [1.01, 1.04, 1.01] }
                  : { scale: 1 }
          }
          transition={
            orbState === 'listening'
              ? { duration: 0.07 }
              : { duration: orbState === 'idle' ? 4.2 : 1.3, repeat: Infinity, ease: 'easeInOut' }
          }
          aria-label={
            orbState === 'listening'
              ? 'Stop listening'
              : orbState === 'speaking'
                ? 'Interrupt speaking'
                : `Speak to ${assistantName}`
          }
          style={{
            width: diameter,
            height: diameter,
            background: 'transparent',
            boxShadow: `0 0 46px ${glowColor}, 0 22px 54px var(--orb-shadow)`,
            borderColor: ringStroke,
          }}
          className="group relative flex flex-col items-center justify-center overflow-hidden rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
            <CrystalizedBall
              preset={crystalPreset}
              color={crystalColor}
              size={0.78}
              strands={5}
              crackle={orbState === 'listening' ? 0.92 : orbState === 'thinking' ? 0.72 : 0.5}
              flares={orbState === 'speaking' ? 0.9 : 0.64}
              glow={0.95}
              sparks={orbState === 'error' ? 0 : 0.42}
              particleCount={settings.desktop.orbSize === 'compact' ? 6000 : 9000}
              fill={0.56}
              motion={orbState === 'thinking' ? 'orbit' : orbState === 'speaking' ? 'drift' : 'rise'}
              particleShape="round"
              depth={0.7}
              sway={0.52}
              twinkle={0.65}
              haze={0.72}
              speed={orbState === 'thinking' ? 1.25 : 1}
              dustSpeed={orbState === 'speaking' ? 1.25 : 0.9}
              interactive
              hoverStrength={0.72}
              intro
              paused={false}
              style={{ width: '100%', height: '100%' }}
            />
          </div>

          <div className="pointer-events-none absolute inset-2 rounded-full border border-white/15" />
          <div className="pointer-events-none absolute inset-5 rounded-full border border-white/[0.06]" />

          {/* Audio-reactive telemetry remains legible above the shader */}
          <div className="relative z-10 flex flex-col items-center justify-center">
            {orbState === 'listening' || orbState === 'speaking' ? (
              <div className="flex h-10 items-center justify-center gap-[3px]">
                {audioBands.slice(0, 11).map((band, i) => {
                  const h =
                    orbState === 'listening'
                      ? Math.max(6, Math.min(34, Math.round(band * 46)))
                      : 8 + Math.round(Math.abs(Math.sin(i * 0.75 + Date.now() * 0.005)) * 20);
                  return (
                    <span
                      key={i}
                      className={`w-[3px] rounded-full transition-all duration-75 ${
                        orbState === 'listening' ? 'bg-[#38DDFB]' : 'bg-[#F1F5F9]'
                      }`}
                      style={{ height: `${h}px` }}
                    />
                  );
                })}
              </div>
            ) : orbState === 'error' ? (
              <AlertTriangle className="h-8 w-8 text-red-300 drop-shadow-[0_0_12px_rgba(248,113,113,0.8)]" />
            ) : orbState === 'thinking' ? (
              <div className="h-3 w-3 rounded-full bg-white shadow-[0_0_18px_rgba(196,181,253,0.95)]" />
            ) : (
              <Mic className="h-7 w-7 text-white/90 transition-transform duration-150 group-hover:scale-110" />
            )}
            <span className="mt-2 font-mono text-[10px] tracking-[0.14em] text-white/75 drop-shadow">
              {orbState === 'speaking'
                ? 'TAP TO STOP'
                : orbState === 'listening'
                  ? 'LISTENING'
                  : settings.voice.muted
                    ? 'MUTED'
                    : STATE_LABEL[orbState].toUpperCase()}
            </span>
          </div>
        </motion.button>
      </div>

      {/* Whisper-quiet Status + Optional Live Transcript + Expandable Control Trigger */}
      <div className="mt-1 flex max-w-sm flex-col items-center text-center">
        {orbError ? (
          <p className="text-xs leading-relaxed text-red-400">{orbError}</p>
        ) : activeToolLabel ? (
          <p className="font-mono text-xs text-amber-400">{activeToolLabel}</p>
        ) : settings.voice.showLiveTranscript && (liveTranscript || latestSpokenReply) ? (
          <p className="line-clamp-2 max-w-[330px] text-xs leading-relaxed text-[var(--text-primary)]">
            {liveTranscript || latestSpokenReply}
          </p>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">{orbStatusText}</p>
        )}

        {/* Minimal single-line action row under the orb */}
        <div className="mt-3 flex items-center gap-2">
          {orbState === 'speaking' || orbState === 'thinking' ? (
            <button
              type="button"
              onClick={onInterrupt}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              Interrupt
            </button>
          ) : null}

          {settings.voice.muted && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <VolumeX className="h-3.5 w-3.5" />
              Muted
            </span>
          )}

          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            aria-expanded={controlsOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <span>{controlsOpen ? 'Hide Controls' : 'Controls'}</span>
            {controlsOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Away Mode Live Guard / Return Activity Report */}
      <AnimatePresence>
        {(awayModeActive || latestAwayReport) && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="mt-4 w-[356px]"
          >
            <AwayReportCard onStopAwayMonitor={onStopAwayMonitor} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Inline Sensitive Action Confirmation Gate (Only appears when approval is needed) */}
      <AnimatePresence>
        {pendingApproval && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="mt-4 w-[356px]"
          >
            <ToolExecutionCard
              invocation={pendingApproval.invocation}
              onApprove={() =>
                onApproveTool(
                  pendingApproval!.conversationId,
                  pendingApproval!.messageId,
                  pendingApproval!.invocation,
                )
              }
              onDeny={() =>
                onDenyTool(
                  pendingApproval!.conversationId,
                  pendingApproval!.messageId,
                  pendingApproval!.invocation,
                )
              }
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dismissible Completed Action Result Card (clickable Chrome/YouTube links, diagnostics, etc.) */}
      <AnimatePresence>
        {showCompletedToolCard && latestCompletedTool && (
          <motion.div
            key={latestCompletedTool.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="relative mt-3 w-[356px]"
          >
            <button
              type="button"
              onClick={() => setDismissedToolId(latestCompletedTool!.id)}
              aria-label="Dismiss action result"
              className="absolute top-2.5 right-2.5 z-10 flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
            <ToolExecutionCard invocation={latestCompletedTool} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expandable Compact Orb Control Panel */}
      <AnimatePresence>
        {controlsOpen && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="mt-4 w-[356px]"
          >
            <OrbControlPanel
              onToggleMic={onToggleMic}
              onSendDirective={onSendDirective}
              onInvokeTool={onInvokeTool}
              onStartAwayMonitor={onStartAwayMonitor}
              onStopAwayMonitor={onStopAwayMonitor}
              onOpenSettings={onOpenSettings}
              onExitOrb={onExitOrb}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
