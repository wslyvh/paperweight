import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { enableFirstAccountLaunch, getLaunchSettings, saveLaunchSettings } from "./autoLaunch";
import { saveGlobalSetting } from "./globalSettings";

const app = vi.hoisted(() => ({ getLoginItemSettings: vi.fn(), setLoginItemSettings: vi.fn() }));
vi.mock("electron", () => ({ app }));
vi.mock("./globalSettings", () => ({ getGlobalSetting: () => true, saveGlobalSetting: vi.fn() }));

function usePlatform(platform: NodeJS.Platform) {
  const original = process.platform;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("PAPERWEIGHT_SEED", undefined);
    Object.defineProperty(process, "platform", { value: platform });
  });
  afterEach(() => {
    Object.defineProperty(process, "platform", { value: original });
    vi.unstubAllEnvs();
  });
}

describe("macOS login items", () => {
  usePlatform("darwin");

  it.each(["not-found", "not-registered"])("skips removal when %s", status => {
    app.getLoginItemSettings.mockReturnValue({ status, openAtLogin: false });
    saveLaunchSettings(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it("respects pending approval even when the saved preference is on", () => {
    app.getLoginItemSettings.mockReturnValue({ status: "requires-approval", openAtLogin: false });
    enableFirstAccountLaunch();
    expect(getLaunchSettings().autoLaunch).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it("changes background mode without registering again", () => {
    app.getLoginItemSettings.mockReturnValue({ status: "enabled", openAtLogin: true });
    saveLaunchSettings(undefined, false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(saveGlobalSetting).toHaveBeenCalledWith("launchMinimized", false);
  });

  it.each([true, false])("verifies the requested state %s", enabled => {
    app.getLoginItemSettings.mockReturnValueOnce({ openAtLogin: !enabled }).mockReturnValue({ openAtLogin: enabled });
    saveLaunchSettings(enabled);
    expect(app.setLoginItemSettings).toHaveBeenCalledOnce();
    expect(saveGlobalSetting).not.toHaveBeenCalledWith("autoLaunch", enabled);
  });

  it.each([true, false])("rejects a refused change to %s", enabled => {
    app.getLoginItemSettings.mockReturnValue({ openAtLogin: !enabled });
    expect(() => saveLaunchSettings(enabled)).toThrow("Could not change");
    expect(saveGlobalSetting).not.toHaveBeenCalled();
  });
});

describe("Windows startup", () => {
  usePlatform("win32");

  it("respects Task Manager even if the command still matches", () => {
    app.getLoginItemSettings.mockReturnValue({
      openAtLogin: true, executableWillLaunchAtLogin: false, launchItems: [{ enabled: false }],
    });
    enableFirstAccountLaunch();
    saveLaunchSettings(undefined, true);
    expect(getLaunchSettings().autoLaunch).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it("recognizes --hidden and verifies changes to arguments", () => {
    const hidden = { openAtLogin: true, executableWillLaunchAtLogin: true, launchItems: [{ enabled: true }] };
    app.getLoginItemSettings.mockReturnValue(hidden);
    expect(getLaunchSettings()).toEqual({ autoLaunch: true, launchMinimized: true });
    expect(app.getLoginItemSettings).toHaveBeenCalledWith({ args: ["--hidden"] });
    saveLaunchSettings(true, true);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(() => saveLaunchSettings(undefined, false)).toThrow("Could not change");
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, args: [] });
    app.getLoginItemSettings.mockReturnValueOnce(hidden).mockReturnValue({ ...hidden, openAtLogin: false });
    saveLaunchSettings(undefined, false);
    expect(getLaunchSettings()).toEqual({ autoLaunch: true, launchMinimized: false });
  });
});

describe("Linux autostart", () => {
  usePlatform("linux");
  let directory: string;
  let file: string;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "paperweight-launch-"));
    file = join(directory, "autostart", "paperweight.desktop");
    vi.stubEnv("XDG_CONFIG_HOME", directory);
    vi.stubEnv("APPIMAGE", "/tmp/My Applications/Paperweight.AppImage");
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it("writes the persistent AppImage path, updates arguments and removes the entry", () => {
    enableFirstAccountLaunch();
    expect(readFileSync(file, "utf8")).toContain('Exec="/tmp/My Applications/Paperweight.AppImage" --hidden');
    expect(getLaunchSettings()).toEqual({ autoLaunch: true, launchMinimized: true });
    saveLaunchSettings(undefined, false);
    expect(getLaunchSettings()).toEqual({ autoLaunch: true, launchMinimized: false });
    saveLaunchSettings(false);
    expect(existsSync(file)).toBe(false);
    expect(saveGlobalSetting).not.toHaveBeenCalled();
  });

  it("recognizes legacy commands but rejects a stale AppImage mount", () => {
    saveLaunchSettings(true);
    writeFileSync(file, "[Desktop Entry]\nExec=/tmp/.mount_old/paperweight --hidden\n");
    expect(getLaunchSettings().autoLaunch).toBe(false);
    writeFileSync(file, `[Desktop Entry]\nExec=${process.env.APPIMAGE} --hidden\n`);
    expect(getLaunchSettings().autoLaunch).toBe(true);
  });

  it.each(["Hidden=true", "X-GNOME-Autostart-enabled=false"])("respects %s", flag => {
    saveLaunchSettings(true);
    const disabled = readFileSync(file, "utf8").replace("X-GNOME-Autostart-enabled=true", flag);
    writeFileSync(file, disabled);
    enableFirstAccountLaunch();
    expect(getLaunchSettings().autoLaunch).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(disabled);
  });
});
