import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getElectron } from "../electronRuntime";
import { getGlobalSetting, saveGlobalSetting } from "./globalSettings";

function desktopFile() {
  const config = process.env.XDG_CONFIG_HOME || join(getElectron().app.getPath("home"), ".config");
  return join(config, "autostart", "paperweight.desktop");
}

function desktopExecutable() {
  // An AppImage's process.execPath lives in a temporary mount.
  const path = process.env.APPIMAGE || process.execPath;
  const executable = path.replaceAll("%", "%%").replace(/["$`\\]/g, "\\$&").replaceAll("\\", "\\\\");
  return `"${executable}"`;
}

function writeDesktopFile(enabled: boolean, minimized: boolean) {
  const file = desktopFile();
  if (!enabled) {
    unlinkSync(file);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Paperweight",
    `Exec=${desktopExecutable()}${minimized ? " --hidden" : ""}`,
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n"));
}

// A disabled entry still exists. Keep it disabled unless the user opts in.
function readLoginItem() {
  if (process.env.PAPERWEIGHT_SEED) {
    const enabled = getGlobalSetting("autoLaunch") ?? false;
    return { registered: enabled, enabled, minimized: getGlobalSetting("launchMinimized") ?? false };
  }

  if (process.platform === "linux") {
    let entry: string;
    try {
      entry = readFileSync(desktopFile(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { registered: false, enabled: false, minimized: false };
    }
    const exec = /^Exec=(.+)$/m.exec(entry)?.[1] ?? "";
    const path = exec.replace(/ --hidden$/, "");
    // Accept older unquoted entries, but not a stale AppImage mount.
    const matchesApp = path === desktopExecutable() || path === (process.env.APPIMAGE || process.execPath);
    const disabled = /^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(entry);
    return { registered: true, enabled: matchesApp && !disabled, minimized: exec.endsWith(" --hidden") };
  }

  const { app } = getElectron();
  if (process.platform === "win32") {
    // openAtLogin matches the exact command, even when Task Manager disabled it.
    const item = app.getLoginItemSettings({ args: ["--hidden"] });
    return {
      registered: item.launchItems.length > 0,
      enabled: item.executableWillLaunchAtLogin,
      minimized: item.openAtLogin,
    };
  }
  const item = app.getLoginItemSettings();
  return {
    registered: item.openAtLogin || item.status === "requires-approval",
    enabled: item.openAtLogin,
    // macOS launches the app without command-line arguments.
    minimized: undefined,
  };
}

export function getLaunchSettings() {
  try {
    const { enabled, minimized } = readLoginItem();
    return {
      autoLaunch: enabled,
      launchMinimized: enabled && (minimized ?? getGlobalSetting("launchMinimized") ?? false),
    };
  } catch {
    // Omit unavailable launch fields without losing unrelated app settings.
    return {};
  }
}

function matches(item: ReturnType<typeof readLoginItem>, enabled: boolean, minimized: boolean) {
  if (!enabled) return !item.registered;
  return item.enabled && (item.minimized === undefined || item.minimized === minimized);
}

function updateLoginItem(current: ReturnType<typeof readLoginItem>, enabled: boolean, minimized?: boolean) {
  const hidden = enabled && (minimized ?? current.minimized ?? false);
  if (!matches(current, enabled, hidden)) {
    writeLoginItem(enabled, hidden);
    if (!matches(readLoginItem(), enabled, hidden)) throw new Error("Could not change launch at login");
  }
  if (current.minimized === undefined && enabled && (minimized !== undefined || !current.enabled)) {
    saveGlobalSetting("launchMinimized", hidden);
  }
}

function writeLoginItem(enabled: boolean, minimized: boolean) {
  if (process.env.PAPERWEIGHT_SEED) {
    // Synthetic profiles simulate login items without modifying the host.
    saveGlobalSetting("autoLaunch", enabled);
    saveGlobalSetting("launchMinimized", minimized);
  } else if (process.platform === "linux") {
    writeDesktopFile(enabled, minimized);
  } else {
    const args = process.platform === "win32" && enabled && minimized ? ["--hidden"] : [];
    getElectron().app.setLoginItemSettings({ openAtLogin: enabled, args });
  }
}

export function saveLaunchSettings(autoLaunch?: boolean, launchMinimized?: boolean) {
  const current = readLoginItem();
  if (autoLaunch === undefined && !current.enabled) return;
  updateLoginItem(current, autoLaunch ?? current.enabled, launchMinimized);
}

export function enableFirstAccountLaunch() {
  if (process.env.PAPERWEIGHT_SEED) return;
  const current = readLoginItem();
  if (!current.registered) updateLoginItem(current, true, true);
}

export function wasLaunchedAsHidden(launchMinimized: boolean): boolean {
  return process.argv.includes("--hidden") ||
    (process.platform === "darwin" && launchMinimized && getElectron().app.getLoginItemSettings().wasOpenedAtLogin);
}
