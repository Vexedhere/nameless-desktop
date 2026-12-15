import { contextBridge, ipcRenderer } from "electron";
import type { AgentPermissionState, AgentScreen, ComputerAction, NamelessComputerBridge } from "../shared/agent";

const bridge: NamelessComputerBridge = {
  isAvailable: () => true,
  getPermissionState: () => ipcRenderer.invoke("computer:permission-state") as Promise<AgentPermissionState>,
  armForSession: () => ipcRenderer.invoke("computer:arm") as Promise<AgentPermissionState>,
  disarm: () => ipcRenderer.invoke("computer:disarm") as Promise<void>,
  captureScreen: () => ipcRenderer.invoke("computer:capture-screen") as Promise<AgentScreen>,
  execute: (action: ComputerAction) => ipcRenderer.invoke("computer:execute", action) as Promise<{ ok: true }>,
};
contextBridge.exposeInMainWorld("namelessComputer", bridge);
