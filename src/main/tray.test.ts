import type { MenuItemConstructorOptions } from "electron";
import type { SyncStatus } from "@shared/types";
import { vi } from "vitest";

const mocks = vi.hoisted(() => ({
  empty: false,
  trays: [] as { menu: MenuItemConstructorOptions[]; menuUpdates: number; tooltip: string; handlers: Record<string, () => void> }[],
}));

vi.mock("electron", () => {
  const image = {
    isEmpty: () => mocks.empty,
    crop: () => image,
    resize: () => image,
    toPNG: () => Buffer.alloc(0),
    addRepresentation: () => {},
  };
  return {
    nativeImage: { createFromPath: () => image, createEmpty: () => image },
    Menu: { buildFromTemplate: (template: MenuItemConstructorOptions[]) => template },
    Tray: class {
      menu: MenuItemConstructorOptions[] = [];
      menuUpdates = 0;
      tooltip = "";
      handlers: Record<string, () => void> = {};
      constructor() { mocks.trays.push(this); }
      setContextMenu(menu: MenuItemConstructorOptions[]) { this.menu = menu; this.menuUpdates++; }
      setToolTip(tooltip: string) { this.tooltip = tooltip; }
      on(event: string, handler: () => void) { this.handlers[event] = handler; }
    },
  };
});

import { createTray, trayStatus, updateTrayStatus } from "./tray";

const now = new Date(2026, 11, 30, 14, 32).getTime();
const synced: SyncStatus = {
  running: false, progress: 0, total: 0, message: "", lastSyncAt: new Date(2026, 11, 30, 14, 20).getTime(),
};
const failed: SyncStatus = { ...synced, error: "Could not reach the mail server for person@example.com" };
const analyzing: SyncStatus = { ...synced, running: true, message: "Analyzing messages" };
const syncing: SyncStatus = { ...synced, running: true, message: "Fetching", progress: 40 };

describe("trayStatus", () => {
  it("shows Idle before any account has synced", () => {
    expect(trayStatus([], now).label).toBe("Idle");
    expect(trayStatus([{ ...synced, lastSyncAt: undefined }], now).label).toBe("Idle");
  });

  it("counts syncing accounts separately from analysis", () => {
    expect(trayStatus([synced, failed, analyzing, syncing], now)).toEqual({
      label: "Syncing…", detail: "Syncing 1 account…",
    });
    expect(trayStatus([synced, failed, analyzing], now)).toEqual({
      label: "Analyzing…", detail: "Analyzing messages…",
    });
  });

  it("distinguishes partial failure from a failed sync for every account", () => {
    expect(trayStatus([failed, synced, failed], now).label).toBe("2 of 3 failed");
    expect(trayStatus([failed, failed], now)).toEqual({
      label: "Sync failed", detail: "2 accounts failed to sync",
    });
    expect(trayStatus([failed], now)).toEqual({
      label: "Sync failed", detail: "1 account failed to sync",
    });
  });

  it("does not count the idle status left by a removed account", () => {
    const idle = { ...synced, lastSyncAt: undefined };
    expect(trayStatus([synced, failed, idle], now).label).toBe("1 of 2 failed");
    expect(trayStatus([synced, idle], now)).toEqual(trayStatus([synced], now));
  });

  it("shows the latest sync time today", () => {
    const earlier = { ...synced, lastSyncAt: new Date(2026, 11, 30, 9, 5).getTime() };
    const status = trayStatus([earlier, synced], now);
    expect(status.label).toMatch(/^Synced \D*(14|0?2)\D20/);
    expect(status.label).toBe(trayStatus([synced], now).label);
    expect(status.detail).toMatch(/^2 accounts · Last sync \D*(14|0?2)\D20/);
  });

  it("shows the date for an older sync", () => {
    const old = { ...synced, lastSyncAt: new Date(2026, 11, 29, 14, 20).getTime() };
    expect(trayStatus([old], now).label).toBe("Synced Dec 29");
  });
});

describe("createTray", () => {
  const open = vi.fn();
  const quit = vi.fn();
  const labels = () => mocks.trays[0].menu.map((item) => item.label);
  const platform = process.platform;
  const setPlatform = (value: string) => Object.defineProperty(process, "platform", { value });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.trays.length = 0;
    mocks.empty = false;
    setPlatform("win32");
  });

  afterEach(() => setPlatform(platform));

  it("keeps a status row above Open Paperweight and Quit", () => {
    createTray("icon.png", { open, quit });
    expect(labels()).toEqual(["Idle", undefined, "Open Paperweight", "Quit"]);
    const click = (label: string) => (mocks.trays[0].menu.find((item) => item.label === label)?.click as () => void)();
    click("Open Paperweight");
    expect(open).toHaveBeenCalledOnce();
    click("Quit");
    expect(quit).toHaveBeenCalledOnce();
  });

  it.each(["win32", "darwin", "linux"])("keeps the longer summary in the tooltip on %s", (value) => {
    setPlatform(value);
    createTray("icon.png", { open, quit });
    updateTrayStatus([synced, synced, synced, synced, failed]);
    expect(mocks.trays[0].tooltip).toBe("Paperweight: 1 of 5 accounts failed to sync");
    expect(mocks.trays[0].menu).toMatchObject([
      { label: "1 of 5 failed", enabled: false },
      { type: "separator" },
      { label: "Open Paperweight" },
      { label: "Quit" },
    ]);
  });

  it("clears the warning after recovery and returns to Idle after reset", () => {
    createTray("icon.png", { open, quit });
    updateTrayStatus([synced, failed]);
    updateTrayStatus([synced, synced]);
    expect(labels()[0]).toMatch(/^Synced /);
    updateTrayStatus([]);
    expect(labels()).toEqual(["Idle", undefined, "Open Paperweight", "Quit"]);
    expect(mocks.trays[0].tooltip).toBe("Paperweight: Idle");
  });

  it("updates the tooltip without rebuilding the menu as sync progresses", () => {
    createTray("icon.png", { open, quit });
    updateTrayStatus([syncing]);
    const updates = mocks.trays[0].menuUpdates;
    updateTrayStatus([{ ...syncing, progress: 80 }]);
    updateTrayStatus([syncing, syncing, analyzing]);
    expect(mocks.trays[0].tooltip).toBe("Paperweight: Syncing 2 accounts…");
    expect(mocks.trays[0].menuUpdates).toBe(updates);
  });

  it("fails rather than creating an invisible tray when the icon is missing", () => {
    mocks.empty = true;
    expect(() => createTray("missing.png", { open, quit })).toThrow("Tray icon");
    expect(mocks.trays).toHaveLength(0);
  });
});
