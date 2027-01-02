import type { SyncStatus } from "@shared/types";
import { CREDENTIALS_UNAVAILABLE_ERROR } from "@shared/secureStorage";

function formatSyncPeriod(start: number, end: number): string {
  const startDate = new Date(start);
  const endDate = new Date(end);
  const startMonth = startDate.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const endMonth = endDate.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const startYear = startDate.getUTCFullYear();
  const endYear = endDate.getUTCFullYear();

  if (startYear === endYear && startDate.getUTCMonth() === endDate.getUTCMonth()) {
    return `${startMonth} ${startYear}`;
  }
  if (startYear === endYear) {
    return `${startMonth}–${endMonth} ${startYear}`;
  }
  return `${startMonth} ${startYear}–${endMonth} ${endYear}`;
}

export function formatRunningSyncStatus(
  status: SyncStatus,
  now = Date.now(),
): string {
  const details = [
    `${status.progress.toLocaleString()} messages processed`,
  ];
  if (status.periodStart !== undefined && status.periodEnd !== undefined) {
    details.push(formatSyncPeriod(status.periodStart, status.periodEnd));
  }
  if (status.startedAt !== undefined) {
    const elapsedMinutes = Math.max(
      0,
      Math.floor((now - status.startedAt) / 60_000),
    );
    details.push(`${elapsedMinutes}m elapsed`);
  }
  return `Syncing... ${details.join(" · ")}`;
}

export function isOAuthTokenError(error?: string): boolean {
  return !!(
    error &&
    (error.includes("Gmail authorization expired") ||
      error.includes("Failed to refresh access token") ||
      error.includes("Authorization expired. Reconnect your account"))
  );
}

/** Sync errors that only a new sign-in can fix. */
export function offersReconnect(error?: string): boolean {
  return isOAuthTokenError(error)
    || error === "Authentication failed. Check your username and password."
    || error === CREDENTIALS_UNAVAILABLE_ERROR;
}

/** Where Settings shows Reconnect: the top banner for unavailable credentials, else the Sync section. */
export function reconnectNavigationState(error?: string): { scrollToTop: true } | { scrollToSync: true } {
  return error === CREDENTIALS_UNAVAILABLE_ERROR ? { scrollToTop: true } : { scrollToSync: true };
}
