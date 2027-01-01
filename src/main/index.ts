import { initializeDatabaseEncryption, getDatabaseKey } from "./databaseEncryption";
import { storageFailureState, type StorageState } from "../shared/secureStorage";
import { app, BrowserWindow, dialog, shell, Menu, ipcMain } from "electron";
import { join } from "path";
import { electronApp, optimizer, is } from "@electron-toolkit/utils";
import { autoUpdater } from "electron-updater";
import { registerIpcHandlers } from "./ipc";
import { onSyncStatusChange, startAllSyncs, startPendingAnalysis } from "./sync-manager";
import { createTray, updateTrayStatus } from "./tray";
import { hasTrayHost } from "./trayHost";
import { startUpdateChecks } from "./updateChecks";
import { hideOnClose, initWindowLifecycle, quitsAfterLastWindow, setTrayAvailable, showWindow } from "./windowLifecycle";
import { APP_CONFIG } from "@shared/config";
import { wasLaunchedAsHidden } from "./services/autoLaunch";
import { hasValidLicense } from "./services/settings";
import { getGlobalSetting } from "./services/globalSettings";
import { initDb } from "./db";
import { appLog } from "./utils/log";
import { initFileLog } from "./utils/file-log";
import { emailToFileKey, getActiveEmail, migrateAccountRegistry, migrateAccountFilenames } from "./credentials";
import { ensureAccountSettingsInDb } from "./services/account";
import {
  seedProfileCountryIfEmpty,
  seedProfileEmailsFromAccounts,
} from "./services/profileSeed";
import { inferHomeCountry } from "./services/pii";
import { runMigrations } from "./migrations";
import { IPC } from "@shared/ipc";
import type { UpdateInfo } from "@shared/ipc";

let startHidden = false;
let hasTray = false;
let lastUpdateInfo: UpdateInfo | null = null;
const isMcpProcess = process.env.PAPERWEIGHT_MCP === "1";

// Isolated seed profile: the directory is the mode. A path here redirects
// userData and disables automatic sync so fake IMAP credentials are not hit.
const seedUserDataDir = process.env.PAPERWEIGHT_SEED;
const mcpUserDataDir = process.env.PAPERWEIGHT_USER_DATA;
if (seedUserDataDir || (isMcpProcess && mcpUserDataDir)) {
  app.setPath("userData", seedUserDataDir ?? mcpUserDataDir!);
  app.setPath("sessionData", app.getPath("userData"));
  app.setAppLogsPath(join(app.getPath("userData"), "logs"));
}

// Only the desktop performs storage migration; MCP remains an independent process.
if (!isMcpProcess && !app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (window) showWindow(window);
});

function handleFatalError(err: Error, context: string): void {
  const message = err.message || String(err);
  const stack = err.stack || "No stack trace";
  const full = `${message}\n\n${stack}`;
  appLog.error(`[${context}]`, full);
  try {
    dialog.showErrorBox("Unexpected Error", full);
  } catch {
    console.error(`[${context}]`, full);
  }
  process.exit(1);
}

process.on("uncaughtException", (err) => handleFatalError(err, "uncaughtException"));
process.on("unhandledRejection", (reason, _promise) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  handleFatalError(err, "unhandledRejection");
});

function iconPath(): string {
  return is.dev ? join(app.getAppPath(), "build", "icon.png") : join(process.resourcesPath, "icon.png");
}

function readCloseToTray(): boolean | undefined {
  return storageState === "ready" ? getGlobalSetting("closeToTray") !== false : undefined;
}

function openWindow(): void {
  startHidden = false;
  const window = BrowserWindow.getAllWindows()[0];
  if (window) showWindow(window);
  else createWindow();
}

function startTray(): boolean {
  try {
    createTray(iconPath(), { open: openWindow, quit: () => app.quit() });
    onSyncStatusChange(updateTrayStatus);
    return true;
  } catch (error) {
    appLog.warn("System tray unavailable:", error instanceof Error ? error.message : String(error));
    return false;
  }
}

// A Linux tray host can start after the app, or stop while it runs.
async function refreshTrayAvailability(): Promise<void> {
  setTrayAvailable(await hasTrayHost());
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1024,
    height: 768,
    minWidth: 800,
    minHeight: 600,
    show: false,
    // Windows and macOS take the icon from the app itself.
    ...(process.platform === "linux" ? { icon: iconPath() } : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  hideOnClose(win);
  if (hasTray) win.on("focus", () => void refreshTrayAvailability());

  win.on("ready-to-show", () => {
    if (!startHidden) {
      win.show();
    }
  });

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: "deny" };
  });

  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  return win;
}

async function startMcpMode(): Promise<void> {
  const { McpStartupError, runMcpServer } = await import("../mcp/server");
  try {
    const quit = () => app.quit();
    await runMcpServer(quit);
  } catch (error) {
    const message = error instanceof McpStartupError
      ? error.message
      : "Could not start. Check Paperweight data and settings.";
    process.stderr.write(`paperweight-mcp: ${message}\n`);
    app.exit(1);
  }
}

let storageState: StorageState = "unavailable";
let storageInitialization: Promise<StorageState> | undefined;

async function initializeAppData(): Promise<StorageState> {
  if (storageState === "ready") {
    try { getDatabaseKey(); return "ready"; } catch { /* Reset or key removal. */ }
  }
  if (storageInitialization) return storageInitialization;
  storageInitialization = (async () => {
    try {
      await initializeDatabaseEncryption(app.getPath("userData"));
      migrateAccountRegistry();
      migrateAccountFilenames();
      await runMigrations();
      seedProfileEmailsFromAccounts();

      const companiesDbPath = is.dev
        ? join(app.getAppPath(), "resources", "companies.db")
        : join(process.resourcesPath, "companies.db");
      const breachesDbPath = is.dev
        ? join(app.getAppPath(), "resources", "breaches.db")
        : join(process.resourcesPath, "breaches.db");

      // Only open the DB if an account is already registered — onboarding creates it on first auth.
      const activeEmail = getActiveEmail();
      if (activeEmail) {
        const dbPath = join(app.getPath("userData"), `${emailToFileKey(activeEmail)}.db`);
        initDb(dbPath, companiesDbPath, breachesDbPath);
        ensureAccountSettingsInDb();
        seedProfileCountryIfEmpty(inferHomeCountry);
      }

      storageState = "ready";
      startPendingAnalysis();
    } catch (error) {
      storageState = storageFailureState(error);
    }
    return storageState;
  })();
  try { return await storageInitialization; } finally { storageInitialization = undefined; }
}

app.whenReady().then(async () => {
  if (isMcpProcess) {
    await startMcpMode();
    return;
  }

  Menu.setApplicationMenu(null);
  initFileLog(join(app.getPath("logs"), "main.log"));

  appLog.info(`Starting ${APP_CONFIG.NAME} v${app.getVersion()} (Electron ${process.versions.electron})`);

  await initializeAppData();

  electronApp.setAppUserModelId(APP_CONFIG.DOMAIN);

  app.on("browser-window-created", (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  registerIpcHandlers();
  ipcMain.handle(IPC.initializeStorage, () => initializeAppData());
  ipcMain.handle(IPC.getLastUpdateInfo, () => lastUpdateInfo);
  ipcMain.handle(IPC.installUpdate, () => autoUpdater.quitAndInstall());

  void hasValidLicense().catch((err) => {
    appLog.error("License validation failed:", err instanceof Error ? err.message : String(err));
  });

  initWindowLifecycle(readCloseToTray);
  hasTray = startTray();
  if (hasTray) void refreshTrayAvailability();
  startHidden = hasTray && wasLaunchedAsHidden(storageState === "ready" && !!getGlobalSetting("launchMinimized"));

  createWindow();
  appLog.info("Window created");

  const emitUpdateDownloaded = (latest: string) => {
    const current = app.getVersion();
    const isMajor = latest.split(".")[0] !== current.split(".")[0];
    lastUpdateInfo = { latest, current, isMajor };
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IPC.updateDownloaded, lastUpdateInfo);
    }
  };

  if (!is.dev && !seedUserDataDir) {
    autoUpdater.logger = appLog;
    autoUpdater.autoDownload = true;
    autoUpdater.on("error", (err) => {
      appLog.warn("Auto-update error:", err);
    });
    autoUpdater.on("update-downloaded", (info) => {
      emitUpdateDownloaded(info.version);
    });
    startUpdateChecks(autoUpdater);
  }

  if (seedUserDataDir) {
    appLog.info("Seed profile enabled; automatic sync disabled");
  } else {
    // Sync all accounts on launch (delayed to let the window render)
    setTimeout(() => {
      appLog.info("Startup sync scheduled for eligible accounts");
      if (storageState === "ready") void startAllSyncs().catch(() => appLog.error("Could not start account sync"));
    }, 3000);

    // Background sync every 20 minutes — picks up any accounts whose worker has finished
    appLog.info("Background sync interval set (20 min)");
    setInterval(() => {
      if (storageState === "ready") void hasValidLicense().then(() => startAllSyncs()).catch(() => appLog.error("Could not refresh account access"));
    }, 20 * 60 * 1000);
  }

  app.on("activate", openWindow);
});

app.on("window-all-closed", () => {
  if (!isMcpProcess && quitsAfterLastWindow()) {
    app.quit();
  }
});
