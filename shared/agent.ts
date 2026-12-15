export type ComputerAction =
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number; y: number; button?: "left" | "right" }
  | { type: "type"; text: string };

export interface AgentScreen {
  id: string;
  name: string;
  width: number;
  height: number;
  dataUrl: string;
}

export interface AgentPermissionState {
  armed: boolean;
  expiresAt: number | null;
}

export interface NamelessComputerBridge {
  isAvailable(): boolean;
  getPermissionState(): Promise<AgentPermissionState>;
  armForSession(): Promise<AgentPermissionState>;
  disarm(): Promise<void>;
  captureScreen(): Promise<AgentScreen>;
  execute(action: ComputerAction): Promise<{ ok: true }>;
}

declare global {
  interface Window {
    namelessComputer?: NamelessComputerBridge;
  }
}
