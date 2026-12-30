import { Menu, nativeImage, Tray } from "electron";
import { APP_CONFIG } from "@shared/config";
import { ANALYZING_MESSAGE, type SyncStatus } from "@shared/types";

interface TrayActions {
  open: () => void;
  quit: () => void;
}

// Keep a reference: a garbage-collected Tray disappears from the system tray.
let tray: Tray | undefined;
let trayActions: TrayActions;
let currentLabel: string | undefined;

/** One line covering every account. It never includes addresses or error details. */
export function trayStatusLabel(statuses: SyncStatus[], now = Date.now()): string | undefined {
  const running = statuses.filter((status) => status.running);
  if (running.some((status) => status.message !== ANALYZING_MESSAGE)) return "Syncing…";
  if (running.length > 0) return `${ANALYZING_MESSAGE}…`;
  if (statuses.some((status) => status.error)) return "Sync failed";

  const lastSyncAt = Math.max(0, ...statuses.map((status) => status.lastSyncAt ?? 0));
  if (!lastSyncAt) return undefined;
  const date = new Date(lastSyncAt);
  return date.toDateString() === new Date(now).toDateString()
    ? `Synced ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : `Synced ${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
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

function render(): void {
  tray?.setToolTip(currentLabel ? `${APP_CONFIG.NAME}: ${currentLabel}` : APP_CONFIG.NAME);
  tray?.setContextMenu(Menu.buildFromTemplate([
    // Some Linux desktops ignore tray tooltips, so repeat the status there.
    ...(currentLabel && process.platform === "linux" ? [{ label: currentLabel, enabled: false }] : []),
    { label: "Open", click: () => trayActions.open() },
    { label: "Quit", click: () => trayActions.quit() },
  ]));
}

export function createTray(iconPath: string, actions: TrayActions): void {
  tray = new Tray(trayImage(iconPath));
  trayActions = actions;
  currentLabel = undefined;
  // On macOS a click opens the menu.
  if (process.platform !== "darwin") tray.on("click", actions.open);
  render();
}

export function updateTrayStatus(statuses: SyncStatus[]): void {
  const label = trayStatusLabel(statuses);
  if (label === currentLabel) return;
  currentLabel = label;
  render();
}
