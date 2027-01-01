import { app, autoUpdater, type BrowserWindow } from "electron";
import { hasTrayHost } from "./trayHost";

/** The saved close setting, or undefined while it cannot be read. */
type ReadCloseToTray = () => boolean | undefined;

let quitting = false;
let trayAvailable = false;
let readCloseToTray: ReadCloseToTray = () => undefined;
const pendingHide = new WeakSet<BrowserWindow>();

export function initWindowLifecycle(readPreference: ReadCloseToTray): void {
  readCloseToTray = readPreference;
  app.on("before-quit", () => { quitting = true; });
  // Installing an update on macOS closes windows before before-quit fires.
  autoUpdater.on("before-quit-for-update", () => { quitting = true; });
}

async function refreshTrayAvailability(): Promise<boolean> {
  trayAvailable = await hasTrayHost();
  return trayAvailable;
}

export function isTrayAvailable(): boolean {
  return trayAvailable;
}

function closeToTray(): boolean | undefined {
  // Never hide a window that the user has no visible way to bring back.
  if (!trayAvailable) return undefined;
  try {
    return readCloseToTray();
  } catch {
    return undefined;
  }
}

export async function configureWindow(win: BrowserWindow, { hasTray, startHidden }: {
  hasTray: boolean;
  startHidden: boolean;
}): Promise<void> {
  hideOnClose(win);
  if (process.platform !== "linux") {
    trayAvailable = hasTray;
    if (!startHidden || !hasTray) win.once("ready-to-show", () => win.show());
    return;
  }

  if (hasTray) win.on("focus", () => void refreshTrayAvailability());
  const trayReady = hasTray && refreshTrayAvailability();
  if (!startHidden) {
    // On Wayland without GPU acceleration, a hidden window may never paint.
    win.webContents.once("did-finish-load", () => win.show());
    return;
  }
  if (await trayReady || win.isDestroyed() || win.isVisible()) return;

  // Keep a trayless login in the taskbar. Wayland can ignore minimize until
  // the window is mapped, so start before loading mail and check at DOM ready.
  pendingHide.add(win);
  win.minimize();
  win.webContents.once("dom-ready", () => {
    if (pendingHide.delete(win) && !win.isMinimized()) win.minimize();
  });
}

function hideOnClose(win: BrowserWindow): void {
  win.on("close", async (event) => {
    if (quitting || closeToTray() !== true) return;
    event.preventDefault();
    if (pendingHide.has(win)) return;
    if (process.platform === "linux") {
      // The desktop can lose its tray host while this window still has focus.
      pendingHide.add(win);
      const available = await refreshTrayAvailability();
      if (!pendingHide.delete(win) || quitting || win.isDestroyed()) return;
      if (!available) {
        win.close();
        return;
      }
    }
    if (!win.isFullScreen()) {
      win.hide();
      return;
    }
    // Hiding a full-screen macOS window leaves an empty black space behind.
    pendingHide.add(win);
    win.once("leave-full-screen", () => {
      if (pendingHide.delete(win)) win.hide();
    });
    win.setFullScreen(false);
  });
}

export function showWindow(win: BrowserWindow): void {
  pendingHide.delete(win);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function quitsAfterLastWindow(): boolean {
  // A quit or update already in progress finishes, and relaunches, by itself.
  if (quitting) return false;
  // macOS apps normally outlive their windows, unless the user chose otherwise.
  return process.platform !== "darwin" || closeToTray() === false;
}
