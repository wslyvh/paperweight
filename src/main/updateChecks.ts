import type { AppUpdater } from "electron-updater";
import { appLog } from "./utils/log";

export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function check(updater: AppUpdater): Promise<void> {
  try {
    // The download that autoDownload starts is not awaited by checkForUpdates.
    const result = await updater.checkForUpdates();
    await result?.downloadPromise;
  } catch (error) {
    appLog.warn("Auto-update check or download failed:", error);
  }
}

/** The app can stay in the tray for weeks, so one check at startup is not enough. */
export function startUpdateChecks(updater: AppUpdater): void {
  const timer = setInterval(() => void check(updater), UPDATE_CHECK_INTERVAL_MS);
  // The downloaded update installs on quit; the next launch checks again.
  updater.once("update-downloaded", () => clearInterval(timer));
  void check(updater);
}
