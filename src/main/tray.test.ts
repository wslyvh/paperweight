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

import { createTray, trayStatusLabel, updateTrayStatus } from "./tray";

const now = new Date(2026, 11, 30, 14, 32).getTime();
const synced: SyncStatus = {
  running: false, progress: 0, total: 0, message: "", lastSyncAt: new Date(2026, 11, 30, 14, 20).getTime(),
};
const failed: SyncStatus = { ...synced, error: "Could not reach the mail server for person@example.com" };
const analyzing: SyncStatus = { ...synced, running: true, message: "Analyzing messages" };
const syncing: SyncStatus = { ...synced, running: true, message: "Fetching", progress: 40 };

describe("trayStatusLabel", () => {
  it("is absent before any account has synced", () => {
    expect(trayStatusLabel([], now)).toBeUndefined();
    expect(trayStatusLabel([{ ...synced, lastSyncAt: undefined }], now)).toBeUndefined();
  });

  it("prefers syncing, then analyzing, then failed", () => {
    expect(trayStatusLabel([synced, failed, analyzing, syncing], now)).toBe("Syncing…");
    expect(trayStatusLabel([synced, failed, analyzing], now)).toBe("Analyzing messages…");
    expect(trayStatusLabel([synced, failed], now)).toBe("Sync failed");
  });

  it("shows the latest sync time today", () => {
    const earlier = { ...synced, lastSyncAt: new Date(2026, 11, 30, 9, 5).getTime() };
    expect(trayStatusLabel([earlier, synced], now)).toMatch(/^Synced \D*(14|0?2)\D20/);
  });

  it("shows the date for an older sync", () => {
    const old = { ...synced, lastSyncAt: new Date(2026, 11, 29, 14, 20).getTime() };
    expect(trayStatusLabel([old], now)).toBe("Synced Dec 29");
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

  it("offers Open and Quit", () => {
    createTray("icon.png", { open, quit });
    expect(labels()).toEqual(["Open", "Quit"]);
    const click = (label: string) => (mocks.trays[0].menu.find((item) => item.label === label)?.click as () => void)();
    click("Open");
    expect(open).toHaveBeenCalledOnce();
    click("Quit");
    expect(quit).toHaveBeenCalledOnce();
  });

  it.each(["win32", "darwin"])("shows status only in the tooltip on %s", (value) => {
    setPlatform(value);
    createTray("icon.png", { open, quit });
    updateTrayStatus([failed]);
    expect(labels()).toEqual(["Open", "Quit"]);
    expect(mocks.trays[0].tooltip).toBe("Paperweight: Sync failed");
  });

  it("also shows status in the menu on Linux, where tooltips are unreliable", () => {
    setPlatform("linux");
    createTray("icon.png", { open, quit });
    updateTrayStatus([failed]);
    expect(labels()).toEqual(["Sync failed", "Open", "Quit"]);
    expect(mocks.trays[0].menu[0].enabled).toBe(false);
  });

  it("does not rebuild the menu for progress alone", () => {
    createTray("icon.png", { open, quit });
    updateTrayStatus([syncing]);
    const updates = mocks.trays[0].menuUpdates;
    updateTrayStatus([{ ...syncing, progress: 80 }]);
    expect(mocks.trays[0].menuUpdates).toBe(updates);
  });

  it("fails rather than creating an invisible tray when the icon is missing", () => {
    mocks.empty = true;
    expect(() => createTray("missing.png", { open, quit })).toThrow("Tray icon");
    expect(mocks.trays).toHaveLength(0);
  });
});
