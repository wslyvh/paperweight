import { app, autoUpdater, type BrowserWindow } from "electron";

/** The saved close setting, or undefined while it cannot be read. */
type ReadCloseToTray = () => boolean | undefined;

let quitting = false;
let trayAvailable = false;
let readCloseToTray: ReadCloseToTray = () => undefined;
const hidingAfterFullScreen = new WeakSet<BrowserWindow>();

export function initWindowLifecycle(readPreference: ReadCloseToTray): void {
  readCloseToTray = readPreference;
  app.on("before-quit", () => { quitting = true; });
  // Installing an update on macOS closes windows before before-quit fires.
  autoUpdater.on("before-quit-for-update", () => { quitting = true; });
}

export function setTrayAvailable(available: boolean): void {
  trayAvailable = available;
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

export function hideOnClose(win: BrowserWindow): void {
  win.on("close", (event) => {
    if (quitting || closeToTray() !== true) return;
    event.preventDefault();
    if (!win.isFullScreen()) {
      win.hide();
      return;
    }
    // Hiding a full-screen macOS window leaves an empty black space behind.
    hidingAfterFullScreen.add(win);
    win.once("leave-full-screen", () => {
      if (hidingAfterFullScreen.delete(win)) win.hide();
    });
    win.setFullScreen(false);
  });
}

export function showWindow(win: BrowserWindow): void {
  hidingAfterFullScreen.delete(win);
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
