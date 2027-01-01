import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { vi } from "vitest";

const electron = vi.hoisted(() => ({ app: undefined as unknown, autoUpdater: undefined as unknown }));
vi.mock("electron", () => electron);

class FakeWindow extends EventEmitter {
  visible = true;
  minimized = false;
  fullScreen = false;
  focused = false;
  hide() { this.visible = false; }
  show() { this.visible = true; }
  focus() { this.focused = true; }
  isMinimized() { return this.minimized; }
  restore() { this.minimized = false; }
  isFullScreen() { return this.fullScreen; }
  setFullScreen(value: boolean) { this.fullScreen = value; }
  close() {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    this.emit("close", event);
    return !event.defaultPrevented;
  }
}

let app: EventEmitter;
let updater: EventEmitter;
let closeToTray: boolean | undefined;
const platform = process.platform;
const setPlatform = (value: string) => Object.defineProperty(process, "platform", { value });
let lifecycle: typeof import("./windowLifecycle");

function openWindow() {
  const fake = new FakeWindow();
  lifecycle.hideOnClose(fake as unknown as BrowserWindow);
  return fake;
}

describe("window lifecycle", () => {
  beforeEach(async () => {
    vi.resetModules();
    closeToTray = true;
    app = new EventEmitter();
    updater = new EventEmitter();
    electron.app = app;
    electron.autoUpdater = updater;
    lifecycle = await import("./windowLifecycle");
    lifecycle.initWindowLifecycle(() => closeToTray);
    lifecycle.setTrayAvailable(true);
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
    const win = openWindow();
    lifecycle.setTrayAvailable(false);
    expect(win.close()).toBe(true);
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
