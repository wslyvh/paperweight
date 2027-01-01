import { vi } from "vitest";

type Callback = (error: Error | null, result?: { stdout: string; stderr: string }) => void;
const execFile = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFile }));

import { hasTrayHost } from "./trayHost";

const platform = process.platform;
const setPlatform = (value: string) => Object.defineProperty(process, "platform", { value });

function answer(replies: Record<string, string | Error>) {
  execFile.mockImplementation((command: string, _args: string[], _options: object, done: Callback) => {
    const reply = replies[command] ?? new Error("ENOENT");
    if (reply instanceof Error) done(reply);
    else done(null, { stdout: reply, stderr: "" });
  });
}

describe("hasTrayHost", () => {
  beforeEach(() => { execFile.mockReset(); setPlatform("linux"); });
  afterEach(() => setPlatform(platform));

  it.each(["win32", "darwin"])("is always present on %s", async (value) => {
    setPlatform(value);
    expect(await hasTrayHost()).toBe(true);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("reads the registered host from dbus-send", async () => {
    answer({ "dbus-send": "method return\n   variant       boolean true\n" });
    expect(await hasTrayHost()).toBe(true);
    answer({ "dbus-send": "method return\n   variant       boolean false\n" });
    expect(await hasTrayHost()).toBe(false);
  });

  it("falls back to gdbus", async () => {
    answer({ gdbus: "(<true>,)\n" });
    expect(await hasTrayHost()).toBe(true);
  });

  it("is absent when nothing answers, as on GNOME without an extension", async () => {
    answer({ "dbus-send": new Error("ServiceUnknown"), gdbus: new Error("ServiceUnknown") });
    expect(await hasTrayHost()).toBe(false);
  });
});
