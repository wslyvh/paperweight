import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const WATCHER = "org.kde.StatusNotifierWatcher";
const HOST_PROPERTY = "IsStatusNotifierHostRegistered";
const TIMEOUT_MS = 2000;

const queries: [command: string, args: string[]][] = [
  ["dbus-send", [
    "--session", "--print-reply", `--dest=${WATCHER}`, "/StatusNotifierWatcher",
    "org.freedesktop.DBus.Properties.Get", `string:${WATCHER}`, `string:${HOST_PROPERTY}`,
  ]],
  ["gdbus", [
    "call", "--session", "--dest", WATCHER, "--object-path", "/StatusNotifierWatcher",
    "--method", "org.freedesktop.DBus.Properties.Get", WATCHER, HOST_PROPERTY,
  ]],
];

/**
 * Whether the desktop displays tray icons. Electron creates a Tray without an
 * error even when nothing shows it, as on GNOME without an extension.
 */
export async function hasTrayHost(): Promise<boolean> {
  if (process.platform !== "linux") return true;
  for (const [command, args] of queries) {
    try {
      const { stdout } = await run(command, args, { timeout: TIMEOUT_MS });
      return /\btrue\b/.test(stdout);
    } catch {
      // The tool is missing or no watcher is running. Try the next one.
    }
  }
  return false;
}
