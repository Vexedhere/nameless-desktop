import type { AwayMonitorEvent, AwayMonitorReport } from '../types/index.ts';

interface MonitorSnapshot {
  timestamp: string;
  cpuPercent: number;
  memoryPercent: number;
  uptimeSeconds: number;
  workspaceFiles: Array<{
    relativePath: string;
    sizeBytes: number;
    modifiedAt: string;
  }>;
}

class AwayMonitorService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt: string | null = null;
  private peakCpu = 0;
  private peakMemory = 0;
  private baselineFiles = new Map<string, { sizeBytes: number; modifiedAt: string }>();
  private events: AwayMonitorEvent[] = [];
  private onEventCb: ((ev: Omit<AwayMonitorEvent, 'id' | 'timestamp'>) => void) | null = null;
  private focusHandler: (() => void) | null = null;
  private visibilityHandler: (() => void) | null = null;

  async start(onEvent: (ev: Omit<AwayMonitorEvent, 'id' | 'timestamp'>) => void): Promise<void> {
    this.stopInternal();
    this.startedAt = new Date().toISOString();
    this.peakCpu = 0;
    this.peakMemory = 0;
    this.events = [];
    this.onEventCb = onEvent;
    this.baselineFiles.clear();

    const baseline = await this.fetchSnapshot();
    if (baseline) {
      this.peakCpu = baseline.cpuPercent;
      this.peakMemory = baseline.memoryPercent;
      for (const f of baseline.workspaceFiles) {
        this.baselineFiles.set(f.relativePath, {
          sizeBytes: f.sizeBytes,
          modifiedAt: f.modifiedAt,
        });
      }
    }

    // Track browser/desktop focus changes while user is away
    this.focusHandler = () => {
      this.recordEvent({
        kind: 'focus_activity',
        detail: 'Desktop window focus / interaction detected while Away Mode was active.',
      });
    };
    this.visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        this.recordEvent({
          kind: 'focus_activity',
          detail: 'Display returned to active foreground state.',
        });
      }
    };
    window.addEventListener('focus', this.focusHandler);
    document.addEventListener('visibilitychange', this.visibilityHandler);

    this.timer = setInterval(() => {
      void this.poll();
    }, 4500);
  }

  private async fetchSnapshot(): Promise<MonitorSnapshot | null> {
    try {
      const res = await fetch('/api/monitor/snapshot');
      if (!res.ok) return null;
      return (await res.json()) as MonitorSnapshot;
    } catch {
      return null;
    }
  }

  private recordEvent(ev: Omit<AwayMonitorEvent, 'id' | 'timestamp'>) {
    const full: AwayMonitorEvent = {
      ...ev,
      id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: new Date().toISOString(),
    };
    this.events.unshift(full);
    this.onEventCb?.(ev);
  }

  private async poll(): Promise<void> {
    const snap = await this.fetchSnapshot();
    if (!snap) return;

    if (snap.cpuPercent > this.peakCpu) {
      this.peakCpu = snap.cpuPercent;
    }
    if (snap.memoryPercent > this.peakMemory) {
      this.peakMemory = snap.memoryPercent;
    }

    if (snap.cpuPercent >= 80) {
      this.recordEvent({
        kind: 'cpu_spike',
        detail: `High CPU utilization detected (${snap.cpuPercent}%).`,
      });
    }
    if (snap.memoryPercent >= 85) {
      this.recordEvent({
        kind: 'memory_spike',
        detail: `High memory usage detected (${snap.memoryPercent}%).`,
      });
    }

    // Diff authorized workspace files
    const currentMap = new Map<string, { sizeBytes: number; modifiedAt: string }>();
    for (const f of snap.workspaceFiles) {
      currentMap.set(f.relativePath, { sizeBytes: f.sizeBytes, modifiedAt: f.modifiedAt });
      const prev = this.baselineFiles.get(f.relativePath);
      if (!prev) {
        this.recordEvent({
          kind: 'file_added',
          detail: `New file created in authorized workspace: ${f.relativePath}`,
        });
      } else if (prev.modifiedAt !== f.modifiedAt || prev.sizeBytes !== f.sizeBytes) {
        this.recordEvent({
          kind: 'file_modified',
          detail: `Workspace file modified: ${f.relativePath}`,
        });
      }
    }

    for (const oldPath of this.baselineFiles.keys()) {
      if (!currentMap.has(oldPath)) {
        this.recordEvent({
          kind: 'file_removed',
          detail: `Workspace file removed or moved: ${oldPath}`,
        });
      }
    }

    this.baselineFiles = currentMap;
  }

  async stopAndBuildReport(): Promise<AwayMonitorReport> {
    await this.poll();
    const endedAt = new Date().toISOString();
    const startMs = this.startedAt ? new Date(this.startedAt).getTime() : Date.now();
    const durationSeconds = Math.max(1, Math.round((Date.now() - startMs) / 1000));

    const mins = Math.floor(durationSeconds / 60);
    const secs = durationSeconds % 60;
    const durationLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

    const summary =
      this.events.length === 0
        ? `All quiet while you were away for ${durationLabel}. Peak CPU reached ${this.peakCpu}% and memory stayed at ${this.peakMemory}%, with zero workspace file changes.`
        : `While you were away for ${durationLabel}, I logged ${this.events.length} event${
            this.events.length === 1 ? '' : 's'
          }. Peak CPU reached ${this.peakCpu}% and memory peaked at ${this.peakMemory}%.`;

    const report: AwayMonitorReport = {
      id: `away_rep_${Date.now()}`,
      startedAt: this.startedAt || endedAt,
      endedAt,
      durationSeconds,
      peakCpuPercent: this.peakCpu,
      peakMemoryPercent: this.peakMemory,
      events: [...this.events],
      summary,
    };

    this.stopInternal();
    return report;
  }

  private stopInternal() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.focusHandler) {
      window.removeEventListener('focus', this.focusHandler);
      this.focusHandler = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }
}

export const awayMonitor = new AwayMonitorService();
