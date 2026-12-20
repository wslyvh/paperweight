import {
  formatRunningSyncStatus,
  isOAuthTokenError,
  offersReconnect,
  reconnectNavigationState,
} from "./syncStatus";
import { CREDENTIALS_UNAVAILABLE_ERROR, STORAGE_READ_ERROR } from "@shared/secureStorage";

describe("SyncStatusBar progress", () => {
  const startedAt = Date.UTC(2026, 0, 1, 12);
  const now = startedAt + 18 * 60 * 1000;

  it.each(["incremental", "historical"] as const)(
    "uses the same message for %s sync",
    (phase) => {
      expect(
        formatRunningSyncStatus(
          {
            running: true,
            progress: 2614,
            total: 65000,
            message: "Fetching messages...",
            phase,
            startedAt,
            periodStart: Date.UTC(2025, 0, 1),
            periodEnd: Date.UTC(2025, 2, 31),
          },
          now,
        ),
      ).toBe(
        "Syncing... 2,614 messages processed · Jan–Mar 2025 · 18m elapsed",
      );
    },
  );

  it("shows zero before the first message is processed", () => {
    expect(
      formatRunningSyncStatus(
        {
          running: true,
          progress: 0,
          total: 0,
          message: "Connecting...",
          startedAt,
        },
        startedAt,
      ),
    ).toBe("Syncing... 0 messages processed · 0m elapsed");
  });

  it("omits the period when none is available", () => {
    expect(
      formatRunningSyncStatus(
        {
          running: true,
          progress: 2614,
          total: 0,
          message: "Fetching messages...",
          startedAt,
        },
        now,
      ),
    ).toBe("Syncing... 2,614 messages processed · 18m elapsed");
  });
});

describe("SyncStatusBar OAuth recovery", () => {
  it("recognizes normalized authorization-expired errors", () => {
    expect(
      isOAuthTokenError(
        "Authorization expired. Reconnect your account to continue syncing.",
      ),
    ).toBe(true);
  });

  it("does not offer OAuth reconnect for unrelated sync errors", () => {
    expect(isOAuthTokenError("Could not reach the mail server.")).toBe(false);
  });
});

describe("SyncStatusBar action", () => {
  it.each([
    [CREDENTIALS_UNAVAILABLE_ERROR, true],
    ["Authorization expired. Reconnect your account to continue syncing.", true],
    ["Authentication failed. Check your username and password.", true],
    [STORAGE_READ_ERROR, false],
    ["Could not reach the mail server.", false],
    [undefined, false],
  ])("offers Reconnect for %s: %s", (error, expected) => {
    expect(offersReconnect(error)).toBe(expected);
  });

  // Settings shows Reconnect for unavailable credentials only in its top banner.
  it.each([
    [CREDENTIALS_UNAVAILABLE_ERROR, { scrollToTop: true }],
    ["Authorization expired. Reconnect your account to continue syncing.", { scrollToSync: true }],
    ["Authentication failed. Check your username and password.", { scrollToSync: true }],
  ])("opens Settings where Reconnect is shown for %s", (error, expected) => {
    expect(reconnectNavigationState(error)).toEqual(expected);
  });
});
