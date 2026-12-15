import React, { useCallback, useEffect, useState } from 'react';
import {
  captureComputerScreen,
  enableComputerSession,
  executeComputerAction,
  getComputerPermissionState,
  stopComputerSession,
  type ComputerPermissionState,
} from '../../services/computerAgent';

type ScreenFrame = { width: number; height: number; mimeType: string; dataUrl: string };

export function ComputerAgentWorkspace({ onClose }: { onClose: () => void }) {
  const [permission, setPermission] = useState<ComputerPermissionState>({ active: false, expiresAtMs: null });
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [typedText, setTypedText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Computer access is off. Enable a session to begin.');
  const [remaining, setRemaining] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const next = await getComputerPermissionState();
      setPermission(next);
      setRemaining(next.expiresAtMs ?? 0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!permission.active) return;
    const timer = window.setInterval(() => {
      setRemaining((value) => {
        if (value <= 1000) {
          setPermission({ active: false, expiresAtMs: null });
          setMessage('Computer access session expired.');
          return 0;
        }
        return value - 1000;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [permission.active]);

  const start = async () => {
    setBusy(true);
    try {
      const next = await enableComputerSession();
      setPermission(next);
      setRemaining(next.expiresAtMs ?? 60_000);
      setMessage('Access enabled for 60 seconds. You are in control; press Stop at any time.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await stopComputerSession();
      setPermission({ active: false, expiresAtMs: null });
      setFrame(null);
      setRemaining(0);
      setMessage('Computer access stopped.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const capture = async () => {
    setBusy(true);
    try {
      const next = await captureComputerScreen();
      setFrame(next);
      setMessage('Screen captured locally. It has not been sent to an AI provider.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const clickScreen = async (event: React.MouseEvent<HTMLImageElement>) => {
    if (!frame || !permission.active) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.round((event.clientX - rect.left) / rect.width * frame.width);
    const y = Math.round((event.clientY - rect.top) / rect.height * frame.height);
    setBusy(true);
    try {
      await executeComputerAction({ type: 'click', x, y, button: 'left' });
      setMessage('Click sent. Capture the screen again to verify the result.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const typeText = async () => {
    if (!typedText.trim()) return;
    setBusy(true);
    try {
      await executeComputerAction({ type: 'type', text: typedText });
      setTypedText('');
      setMessage('Text entered. Capture the screen again to verify the result.');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <section className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0d12] text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <div className="text-xs font-semibold tracking-[0.2em] text-sky-300">NAMELESS LABS / COMPUTER AGENT</div>
            <h2 className="mt-1 text-lg font-semibold">Desktop control workspace</h2>
          </div>
          <button onClick={onClose} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5">Close</button>
        </header>
        <div className="grid min-h-0 gap-4 overflow-auto p-5 lg:grid-cols-[1fr_280px]">
          <div className="min-w-0">
            <div className="mb-2 flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
              <span>Local screen preview</span><span>{frame ? frame.width + ' × ' + frame.height : 'Not captured'}</span>
            </div>
            <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black">
              {frame ? <img src={frame.dataUrl} onClick={clickScreen} className={`max-h-[52vh] w-full object-contain ${permission.active ? 'cursor-crosshair' : ''}`} alt="Captured desktop. Click an area to send a click." /> :
                <div className="px-6 py-16 text-center text-sm text-slate-500">Enable a session, then capture your desktop to preview it here.</div>}
            </div>
            <p className="mt-2 text-xs text-slate-500">Click a position in the preview to send a left-click. Screen images stay local unless you separately choose to share them with an AI model.</p>
          </div>
          <aside className="space-y-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Desktop permission</span>
                <span className={`rounded-full px-2 py-1 text-[10px] ${permission.active ? 'bg-emerald-400/10 text-emerald-300' : 'bg-white/5 text-slate-400'}`}>{permission.active ? 'ACTIVE' : 'OFF'}</span>
              </div>
              <div className="mt-3 font-mono text-2xl">{permission.active ? Math.ceil(remaining / 1000) + 's' : '—'}</div>
              <div className="mt-1 text-[11px] text-slate-500">Session automatically expires after 60 seconds.</div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button disabled={busy || permission.active} onClick={() => void start()} className="rounded-lg bg-sky-300 px-3 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-40">Enable access</button>
                <button disabled={busy || !permission.active} onClick={() => void stop()} className="rounded-lg border border-rose-400/30 px-3 py-2.5 text-xs text-rose-200 disabled:opacity-40">Stop now</button>
              </div>
              <button disabled={busy || !permission.active} onClick={() => void capture()} className="mt-2 w-full rounded-lg border border-white/10 px-3 py-2.5 text-xs text-white disabled:opacity-40">Capture screen</button>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-xs font-medium">Keyboard input</div>
              <textarea value={typedText} onChange={(event) => setTypedText(event.target.value)} maxLength={500} rows={3} placeholder="Type into the currently focused app…" className="mt-3 w-full resize-none rounded-lg border border-white/10 bg-black/30 p-3 text-xs outline-none focus:border-sky-300/50" />
              <button disabled={busy || !permission.active || !typedText.trim()} onClick={() => void typeText()} className="mt-2 w-full rounded-lg bg-white/10 px-3 py-2.5 text-xs hover:bg-white/15 disabled:opacity-40">Send keystrokes</button>
            </div>
            <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3 text-[11px] leading-relaxed text-amber-100/70">
              Early preview: actions are manually triggered. Autonomous AI planning and action-by-action approvals are not connected yet.
            </div>
          </aside>
        </div>
        <footer className="border-t border-white/10 px-5 py-3 text-[11px] text-slate-400" role="status">{message}</footer>
      </section>
    </div>
  );
}
