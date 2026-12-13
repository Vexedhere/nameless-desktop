import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Eye,
  FileText,
  MemoryStick,
  Volume2,
  X,
} from 'lucide-react';
import { voiceEngine } from '../../services/voiceEngine.ts';
import { useAppStore } from '../../stores/useAppStore.ts';

interface AwayReportCardProps {
  onStopAwayMonitor: () => Promise<void>;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AwayReportCard: React.FC<AwayReportCardProps> = ({ onStopAwayMonitor }) => {
  const awayModeActive = useAppStore((s) => s.awayModeActive);
  const awayStartedAt = useAppStore((s) => s.awayStartedAt);
  const awayLiveEvents = useAppStore((s) => s.awayLiveEvents);
  const latestAwayReport = useAppStore((s) => s.latestAwayReport);
  const dismissLatestAwayReport = useAppStore((s) => s.dismissLatestAwayReport);
  const settings = useAppStore((s) => s.settings);

  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!awayModeActive || !awayStartedAt) {
      setElapsedSec(0);
      return;
    }
    const startMs = new Date(awayStartedAt).getTime();
    const tick = () => setElapsedSec(Math.max(0, Math.round((Date.now() - startMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [awayModeActive, awayStartedAt]);

  if (awayModeActive) {
    const latestEvent = awayLiveEvents[awayLiveEvents.length - 1];
    return (
      <div
        className="rounded-2xl border border-[var(--accent)]/45 bg-[var(--bg-surface)] p-3.5"
        style={{ boxShadow: '0 18px 44px var(--orb-shadow)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 animate-pulse text-[var(--accent)]" />
            <span className="text-xs font-medium text-[var(--text-primary)]">
              Away Monitor Armed
            </span>
          </div>
          <span className="font-mono text-xs tabular-nums text-[var(--accent)]">
            {formatDuration(elapsedSec)}
          </span>
        </div>

        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
          Watching CPU/RAM load, window focus activity, and authorized workspace files.
          {awayLiveEvents.length > 0
            ? ` ${awayLiveEvents.length} event${awayLiveEvents.length === 1 ? '' : 's'} logged.`
            : ' Quiet so far.'}
        </p>

        {latestEvent && (
          <div className="mt-2 truncate rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)]">
            {latestEvent.detail}
          </div>
        )}

        <button
          type="button"
          onClick={() => void onStopAwayMonitor()}
          className="mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--btn-primary-bg)] text-xs font-medium text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)]"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          I&apos;m Back — Show Activity Report
        </button>
      </div>
    );
  }

  if (!latestAwayReport) {
    return null;
  }

  const handleReadAloud = () => {
    voiceEngine.cancelSpeech();
    voiceEngine.speak(latestAwayReport.summary, {
      voiceName: settings.voice.voiceName,
      rate: settings.voice.rate,
      pitch: settings.voice.pitch,
    });
  };

  return (
    <div
      className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4"
      style={{ boxShadow: '0 18px 44px var(--orb-shadow)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Away Activity Report
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleReadAloud}
            title="Read report aloud"
            aria-label="Read report aloud"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <Volume2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={dismissLatestAwayReport}
            title="Dismiss report"
            aria-label="Dismiss report"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
        {latestAwayReport.summary}
      </p>

      {/* Peak Telemetry Summary Row */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2">
          <div className="text-[10px] text-[var(--text-muted)]">Away Time</div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[var(--text-primary)]">
            {formatDuration(latestAwayReport.durationSeconds)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2">
          <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
            <Cpu className="h-3 w-3" /> Peak CPU
          </div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[var(--text-primary)]">
            {latestAwayReport.peakCpuPercent}%
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2">
          <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
            <MemoryStick className="h-3 w-3" /> Peak RAM
          </div>
          <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[var(--text-primary)]">
            {latestAwayReport.peakMemoryPercent}%
          </div>
        </div>
      </div>

      {latestAwayReport.events.length > 0 && (
        <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto border-t border-[var(--border-subtle)] pt-2.5">
          {latestAwayReport.events.slice(-6).reverse().map((ev) => (
            <div
              key={ev.id}
              className="flex items-start gap-2 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]"
            >
              <FileText className="mt-0.5 h-3 w-3 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0 flex-1">
                <div className="font-medium capitalize text-[var(--text-primary)]">
                  {ev.kind.replace(/_/g, ' ')}
                </div>
                <div className="truncate text-[var(--text-muted)]">{ev.detail}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
