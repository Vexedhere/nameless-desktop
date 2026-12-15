import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './bridge';

export interface ComputerPermissionState {
  active: boolean;
  expiresAtMs: number | null;
}

export type ComputerAction =
  | { type: 'move'; x: number; y: number }
  | { type: 'click'; x: number; y: number; button?: 'left' | 'right' }
  | { type: 'type'; text: string };

function requireNative(): void {
  if (!isTauriRuntime()) throw new Error('Nameless Computer Agent is available in the installed desktop app.');
}

export async function getComputerPermissionState(): Promise<ComputerPermissionState> {
  requireNative();
  return invoke<ComputerPermissionState>('computer_agent_permission_state');
}
export async function enableComputerSession(): Promise<ComputerPermissionState> {
  requireNative();
  return invoke<ComputerPermissionState>('computer_agent_enable_session');
}
export async function stopComputerSession(): Promise<void> {
  requireNative();
  await invoke('computer_agent_stop_session');
}
export async function captureComputerScreen(): Promise<{
  width: number; height: number; mimeType: string; dataUrl: string;
}> {
  requireNative();
  return invoke('computer_agent_capture_screen');
}
export async function executeComputerAction(action: ComputerAction): Promise<{ ok: boolean }> {
  requireNative();
  return invoke('computer_agent_execute', { action });
}
