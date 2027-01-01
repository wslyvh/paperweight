import { EventEmitter } from "node:events";
import { vi } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("./utils/log", () => ({ appLog: { warn } }));

import { startUpdateChecks, UPDATE_CHECK_INTERVAL_MS } from "./updateChecks";

class FakeUpdater extends EventEmitter {
  checkForUpdates = vi.fn<() => Promise<{ downloadPromise?: Promise<string[]> } | null>>(async () => null);
}

const start = (updater: FakeUpdater) => startUpdateChecks(updater as unknown as Parameters<typeof startUpdateChecks>[0]);

describe("startUpdateChecks", () => {
  beforeEach(() => { vi.useFakeTimers(); warn.mockClear(); });
  afterEach(() => { vi.useRealTimers(); });

  it("checks at startup and keeps checking while the app stays open", async () => {
    const updater = new FakeUpdater();
    start(updater);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * UPDATE_CHECK_INTERVAL_MS);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
  });

  it("stops once an update is ready to install", async () => {
    const updater = new FakeUpdater();
    start(updater);
    updater.emit("update-downloaded", { version: "2.0.0" });
    await vi.advanceTimersByTimeAsync(2 * UPDATE_CHECK_INTERVAL_MS);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("logs a failed check or download and tries again later", async () => {
    const updater = new FakeUpdater();
    updater.checkForUpdates
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(async () => ({ downloadPromise: Promise.reject(new Error("interrupted")) }));
    start(updater);
    await vi.advanceTimersByTimeAsync(2 * UPDATE_CHECK_INTERVAL_MS);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
  });
});
