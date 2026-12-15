import { app, BrowserWindow, desktopCapturer, ipcMain, screen } from "electron";
import path from "node:path";
import { Button, mouse, keyboard } from "@nut-tree-fork/nut-js";
import type { ComputerAction } from "../shared/agent";
import { armSession, assertSessionArmed, disarmSession, permissionExpiry } from "./security/permissions";

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180, height: 780, minWidth: 820, minHeight: 600,
    backgroundColor: "#09090b", title: "Nameless Desktop",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
  mainWindow.on("closed", () => { mainWindow = null; });
}

function registerComputerIpc(): void {
  ipcMain.handle("computer:permission-state", () => ({
    armed: permissionExpiry() !== null, expiresAt: permissionExpiry(),
  }));
  ipcMain.handle("computer:arm", () => ({ armed: true, expiresAt: armSession() }));
  ipcMain.handle("computer:disarm", () => { disarmSession(); });

  ipcMain.handle("computer:capture-screen", async () => {
    assertSessionArmed();
    const primary = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: Math.min(primary.size.width, 1600), height: Math.min(primary.size.height, 1000) },
      fetchWindowIcons: false,
    });
    const source = sources.find((item) => item.display_id === String(primary.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error("No screen image is available.");
    return { id: source.id, name: source.name, width: primary.size.width, height: primary.size.height, dataUrl: source.thumbnail.toDataURL() };
  });

  ipcMain.handle("computer:execute", async (_event, action: ComputerAction) => {
    assertSessionArmed();
    if (!action || typeof action !== "object" || !("type" in action)) throw new Error("Invalid computer action.");
    const { width, height } = screen.getPrimaryDisplay().size;
    if (action.type === "move" || action.type === "click") {
      if (!Number.isFinite(action.x) || !Number.isFinite(action.y)) throw new Error("Invalid pointer coordinates.");
      const x = Math.max(0, Math.min(width - 1, Math.round(action.x)));
      const y = Math.max(0, Math.min(height - 1, Math.round(action.y)));
      await mouse.setPosition({ x, y });
      if (action.type === "click") await mouse.click(action.button === "right" ? Button.RIGHT : Button.LEFT);
      return { ok: true as const };
    }
    if (action.type === "type") {
      if (typeof action.text !== "string" || action.text.length > 2000) throw new Error("Text must be 2,000 characters or fewer.");
      await keyboard.type(action.text);
      return { ok: true as const };
    }
    throw new Error("This computer action is not supported.");
  });
}

app.whenReady().then(() => {
  registerComputerIpc();
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("before-quit", () => disarmSession());
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
