import { Menu, nativeImage, Tray } from "electron";
import { APP_CONFIG } from "@shared/config";
import { ANALYZING_MESSAGE, type SyncStatus } from "@shared/types";

interface TrayActions {
  open: () => void;
  quit: () => void;
}

interface TrayStatus {
  label: string;
  detail: string;
}

// Keep a reference: a garbage-collected Tray disappears from the system tray.
let tray: Tray | undefined;
let trayActions: TrayActions;
let currentStatus: TrayStatus | undefined;

function accountCount(count: number): string {
  return `${count} ${count === 1 ? "account" : "accounts"}`;
}

/** Keep both the menu and tooltip free of addresses and provider errors. */
export function trayStatus(statuses: SyncStatus[], now = Date.now()): TrayStatus {
  const running = statuses.filter((status) => status.running);
  const syncing = running.filter((status) => status.message !== ANALYZING_MESSAGE).length;
  if (syncing) return { label: "Syncing…", detail: `Syncing ${accountCount(syncing)}…` };
  if (running.length) return { label: "Analyzing…", detail: `${ANALYZING_MESSAGE}…` };

  // Stopped or removed accounts leave an idle status with no sync result.
  const results = statuses.filter((status) => status.error || status.lastSyncAt);
  if (!results.length) return { label: "Idle", detail: "Idle" };
  const failed = results.filter((status) => status.error).length;
  if (failed === results.length) {
    return { label: "Sync failed", detail: `${accountCount(failed)} failed to sync` };
  }
  if (failed) {
    const count = `${failed} of ${results.length}`;
    return { label: `${count} failed`, detail: `${count} accounts failed to sync` };
  }

  const lastSyncAt = Math.max(...results.map((status) => status.lastSyncAt ?? 0));
  const date = new Date(lastSyncAt);
  const when = date.toDateString() === new Date(now).toDateString()
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const label = `Synced ${when}`;
  return { label, detail: results.length === 1 ? label : `${results.length} accounts · Last sync ${when}` };
}

function trayImage(iconPath: string) {
  const source = nativeImage.createFromPath(iconPath);
  if (source.isEmpty()) throw new Error("Tray icon could not be loaded");
  // Trim the app icon's wide margin so the artwork stays legible at tray size.
  const artwork = source.crop({ x: 56, y: 55, width: 400, height: 400 });
  const size = process.platform === "darwin" ? 18 : process.platform === "win32" ? 16 : 24;
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const pixels = size * scaleFactor;
    image.addRepresentation({
      scaleFactor,
      width: pixels,
      height: pixels,
      buffer: artwork.resize({ width: pixels, height: pixels, quality: "best" }).toPNG(),
    });
  }
  return image;
}

export function createTray(iconPath: string, actions: TrayActions): void {
  tray = new Tray(trayImage(iconPath));
  trayActions = actions;
  currentStatus = undefined;
  // On macOS a click opens the menu.
  if (process.platform !== "darwin") tray.on("click", actions.open);
  updateTrayStatus([]);
}

export function updateTrayStatus(statuses: SyncStatus[]): void {
  const next = trayStatus(statuses);
  if (next.detail !== currentStatus?.detail) {
    tray?.setToolTip(`${APP_CONFIG.NAME}: ${next.detail}`);
  }
  if (next.label !== currentStatus?.label) {
    tray?.setContextMenu(Menu.buildFromTemplate([
      { label: next.label, enabled: false },
      { type: "separator" },
      { label: `Open ${APP_CONFIG.NAME}`, click: () => trayActions.open() },
      { label: "Quit", click: () => trayActions.quit() },
    ]));
  }
  currentStatus = next;
}
