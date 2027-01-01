import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { vi } from "vitest";

const electron = vi.hoisted(() => ({ app: undefined as unknown, autoUpdater: undefined as unknown }));
vi.mock("electron", () => electron);
const hasTrayHost = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("./trayHost", () => ({ hasTrayHost }));

class FakeWindow extends EventEmitter {
  webContents = new EventEmitter();
  visible = false;
  closed = false;
  minimized = false;
  fullScreen = false;
  focused = false;
  hide() { this.visible = false; }
  show() { this.visible = true; }
  focus() { this.focused = true; }
  isVisible() { return this.visible; }
  isDestroyed() { return this.closed; }
  minimize() { this.minimized = true; }
  isMinimized() { return this.minimized; }
  restore() { this.minimized = false; }
  isFullScreen() { return this.fullScreen; }
  setFullScreen(value: boolean) { this.fullScreen = value; }
  close() {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    this.emit("close", event);
    this.closed = !event.defaultPrevented;
    return this.closed;
  }
}

let app: EventEmitter;
let updater: EventEmitter;
let closeToTray: boolean | undefined;
const platform = process.platform;
const setPlatform = (value: string) => Object.defineProperty(process, "platform", { value });
let lifecycle: typeof import("./windowLifecycle");

function openWindow({ hasTray = true } = {}) {
  const fake = new FakeWindow();
  void lifecycle.configureWindow(fake as unknown as BrowserWindow, { hasTray, startHidden: false });
  if (process.platform === "linux") fake.webContents.emit("did-finish-load");
  else fake.emit("ready-to-show");
  return fake;
}

async function backgroundLogin(hasTray = true) {
  setPlatform("linux");
  const fake = new FakeWindow();
  await lifecycle.configureWindow(fake as unknown as BrowserWindow, { hasTray, startHidden: true });
  return fake;
}

describe("window lifecycle", () => {
  beforeEach(async () => {
    vi.resetModules();
    setPlatform("darwin");
    hasTrayHost.mockReset().mockResolvedValue(true);
    closeToTray = true;
    app = new EventEmitter();
    updater = new EventEmitter();
    electron.app = app;
    electron.autoUpdater = updater;
    lifecycle = await import("./windowLifecycle");
    lifecycle.initWindowLifecycle(() => closeToTray);
  });

  afterEach(() => setPlatform(platform));

  it("hides the window instead of closing it", () => {
    const win = openWindow();
    expect(win.close()).toBe(false);
    expect(win.visible).toBe(false);
  });

  it("follows a changed close setting without reopening the window", () => {
    const win = openWindow();
    closeToTray = false;
    expect(win.close()).toBe(true);
  });

  it("closes the window when the app quits", () => {
    const win = openWindow();
    app.emit("before-quit");
    expect(win.close()).toBe(true);
  });

  it("closes the window when an update installs", () => {
    const win = openWindow();
    updater.emit("before-quit-for-update");
    expect(win.close()).toBe(true);
  });

  it("leaves full screen before hiding", () => {
    const win = openWindow();
    win.fullScreen = true;
    expect(win.close()).toBe(false);
    expect(win.fullScreen).toBe(false);
    expect(win.visible).toBe(true);
    win.emit("leave-full-screen");
    expect(win.visible).toBe(false);
  });

  it("stays open when reopened while leaving full screen", () => {
    const win = openWindow();
    win.fullScreen = true;
    win.close();
    lifecycle.showWindow(win as unknown as BrowserWindow);
    win.emit("leave-full-screen");
    expect(win.visible).toBe(true);
  });

  it("closes the window when no tray can bring it back", () => {
    const win = openWindow({ hasTray: false });
    expect(win.close()).toBe(true);
  });

  it("shows a normal Linux launch without waiting for a paint or tray check", () => {
    setPlatform("linux");
    expect(openWindow().visible).toBe(true);
  });

  it("minimizes a Linux background login when no desktop is displaying the tray", async () => {
    hasTrayHost.mockResolvedValue(false);
    const win = await backgroundLogin();
    expect(win.minimized).toBe(true);
    win.minimized = false; // Wayland ignored the first request before mapping the window.
    win.webContents.emit("dom-ready");
    expect(win.minimized).toBe(true);
    expect(win.visible).toBe(false);
    expect(win.close()).toBe(true);
  });

  it("keeps a trayless login open if the user launches again before the page loads", async () => {
    const win = await backgroundLogin(false);
    lifecycle.showWindow(win as unknown as BrowserWindow);
    win.webContents.emit("dom-ready");
    expect(win).toMatchObject({ visible: true, minimized: false });
  });

  it("keeps a Linux background login hidden when a tray is available", async () => {
    const win = await backgroundLogin();
    win.webContents.emit("did-finish-load");
    win.emit("ready-to-show");
    expect(lifecycle.isTrayAvailable()).toBe(true);
    expect(win).toMatchObject({ visible: false, minimized: false });
  });

  it("closes normally if the Linux tray disappeared since the last focus", async () => {
    setPlatform("linux");
    const win = openWindow();
    await vi.waitFor(() => expect(lifecycle.isTrayAvailable()).toBe(true));
    hasTrayHost.mockResolvedValue(false);
    win.close();
    await vi.waitFor(() => expect(win.closed).toBe(true));
    expect(lifecycle.isTrayAvailable()).toBe(false);
  });

  it("honors Open while checking the Linux tray on close", async () => {
    setPlatform("linux");
    const win = openWindow();
    await vi.waitFor(() => expect(lifecycle.isTrayAvailable()).toBe(true));
    hasTrayHost.mockResolvedValue(false);
    win.close();
    win.close();
    lifecycle.showWindow(win as unknown as BrowserWindow);
    await vi.waitFor(() => expect(lifecycle.isTrayAvailable()).toBe(false));
    expect(hasTrayHost).toHaveBeenCalledTimes(2);
    expect(win).toMatchObject({ visible: true, closed: false });
  });

  it.each([
    ["is unknown", () => { closeToTray = undefined; }],
    ["cannot be read", () => { lifecycle.initWindowLifecycle(() => { throw new Error("locked"); }); }],
  ])("closes the window when the preference %s", (_case, arrange) => {
    const win = openWindow();
    arrange();
    expect(win.close()).toBe(true);
  });

  it.each(["win32", "linux"])("quits after the last window on %s", (value) => {
    setPlatform(value);
    expect(lifecycle.quitsAfterLastWindow()).toBe(true);
  });

  it("quits after the last window on macOS only when the user chose to", () => {
    setPlatform("darwin");
    openWindow();
    expect(lifecycle.quitsAfterLastWindow()).toBe(false);
    closeToTray = undefined;
    expect(lifecycle.quitsAfterLastWindow()).toBe(false);
    closeToTray = false;
    expect(lifecycle.quitsAfterLastWindow()).toBe(true);
  });

  it("leaves quitting to the updater while it installs", () => {
    setPlatform("darwin");
    closeToTray = false;
    updater.emit("before-quit-for-update");
    expect(lifecycle.quitsAfterLastWindow()).toBe(false);
  });

  it("shows and focuses a hidden, minimized window", () => {
    const win = openWindow();
    win.close();
    win.minimized = true;
    lifecycle.showWindow(win as unknown as BrowserWindow);
    expect(win).toMatchObject({ visible: true, minimized: false, focused: true });
  });
});
