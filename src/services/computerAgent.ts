import type { AgentPermissionState, AgentScreen, ComputerAction } from "../../shared/agent";

function bridge() {
  if (!window.namelessComputer?.isAvailable()) {
    throw new Error("Nameless Computer Agent requires the Electron desktop application.");
  }
  return window.namelessComputer;
}
export const computerAgent = {
  permissionState: (): Promise<AgentPermissionState> => bridge().getPermissionState(),
  enableSession: (): Promise<AgentPermissionState> => bridge().armForSession(),
  stop: (): Promise<void> => bridge().disarm(),
  captureScreen: (): Promise<AgentScreen> => bridge().captureScreen(),
  execute: (action: ComputerAction): Promise<{ ok: true }> => bridge().execute(action),
};
