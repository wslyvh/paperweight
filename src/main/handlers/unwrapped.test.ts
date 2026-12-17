import { expect, it, vi } from "vitest";
import { registerStatsHandlers } from "./stats";
import { IPC } from "@shared/ipc";

const state = vi.hoisted(() => ({
  running: true,
  analysisPending: true,
  queued: false,
}));
const handlers = vi.hoisted(() => new Map());
vi.mock("./access", () => ({
  handle: (key: string, fn: unknown) => handlers.set(key, fn),
}));
vi.mock("../credentials", () => ({ getActiveEmail: () => "test@example.org" }));
vi.mock("../sync-manager", () => ({
  getSyncStatus: () => state,
  isAnalysisQueued: () => state.queued,
}));
vi.mock("../services/sync", () => ({
  getSyncState: () => ({ historical_done: true }),
}));
vi.mock("../services/stats", () => ({}));
vi.mock("../services/unwrapped", () => ({ unwrapped: () => "story" }));

it("waits for queued or active analysis without blocking ordinary refreshes", () => {
  registerStatsHandlers();
  const load = () => handlers.get(IPC.getUnwrapped)(null, "test@example.org");
  expect(load()).toBe("syncing");
  state.running = false;
  state.queued = true;
  expect(load()).toBe("syncing");
  state.queued = false;
  expect(load).toThrow();
  state.analysisPending = false;
  expect(load()).toBe("story");
  state.running = true;
  expect(load()).toBe("story");
});
