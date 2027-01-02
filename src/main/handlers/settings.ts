import { handle } from "./access";
import { ipcMain, shell } from "electron";
import { IPC } from "@shared/ipc";
import { isLicenseKey, isString } from "@shared/validation";
import {
  activateLicense,
  deleteLicense,
  getLicenseStatus,
  getMcpSetup,
  requirePro,
} from "../services/settings";
import { saveLaunchSettings } from "../services/autoLaunch";
import { saveSetting } from "../services/settings";
import { getGlobalSetting, saveGlobalSetting } from "../services/globalSettings";
import { buildAppSettings } from "../services/appSettings";
import { startAllSyncs } from "../sync-manager";
import { dataLog } from "../utils/log";

export function registerSettingsHandlers(): void {
  // --- License ---

  handle(IPC.activateLicense, async (_event, key: unknown) => {
    if (!isLicenseKey(key)) throw new Error("Invalid license key");
    const status = await activateLicense(key);
    if (status.active) startAllSyncs();
    return status;
  });

  handle(IPC.getLicenseStatus, async () => await getLicenseStatus());

  handle(IPC.deactivateLicense, () => {
    deleteLicense();
  });

  // --- App settings ---

  ipcMain.on(IPC.getSettings, (event) => {
    try { event.returnValue = buildAppSettings(); } catch { event.returnValue = {}; }
  });

  handle(IPC.saveSettings, async (_event, settings: unknown) => {
    if (!settings || typeof settings !== "object") {
      throw new Error("Invalid settings");
    }
    const s = settings as Record<string, unknown>;
    const changedKeys = Object.keys(s)
      .filter((key) => ![
        "agentAccess",
        "agentMaskPersonalData",
        "confirmAgentActions",
        "confirmAgentUnmask",
      ].includes(key))
      .join(", ");

    if (s.launchMinimized !== undefined && typeof s.launchMinimized !== "boolean") {
      throw new Error("Invalid launchMinimized");
    }
    if (s.autoLaunch !== undefined && typeof s.autoLaunch !== "boolean") {
      throw new Error("Invalid autoLaunch");
    }
    if (s.autoLaunch !== undefined || s.launchMinimized !== undefined) {
      saveLaunchSettings(s.autoLaunch, s.launchMinimized);
    }

    if (s.closeToTray !== undefined) {
      if (typeof s.closeToTray !== "boolean") throw new Error("Invalid closeToTray");
      saveGlobalSetting("closeToTray", s.closeToTray);
    }

    if (s.userName !== undefined) {
      if (typeof s.userName !== "string") throw new Error("Invalid userName");
      saveSetting("userName", s.userName);
    }

    if (s.syncFolderIds !== undefined) {
      if (
        !Array.isArray(s.syncFolderIds) ||
        s.syncFolderIds.length === 0 ||
        s.syncFolderIds.length > 500 ||
        !s.syncFolderIds.every(
          (folderId) => typeof folderId === "string" && folderId.trim().length > 0,
        )
      ) {
        throw new Error("Select at least one valid email folder");
      }
      saveSetting("syncFolderIds", JSON.stringify([...new Set(s.syncFolderIds)]));
    }

    if (s.colorTheme !== undefined) {
      if (s.colorTheme !== "dim" && s.colorTheme !== "silk") {
        throw new Error("Invalid colorTheme");
      }
      saveGlobalSetting("colorTheme", s.colorTheme);
    }

    if (s.agentAccess !== undefined) {
      if (s.agentAccess !== "off") await requirePro();
      if (
        s.agentAccess !== "off"
        && s.agentAccess !== "read"
        && s.agentAccess !== "actions"
      ) {
        throw new Error("Invalid agentAccess");
      }
      if (
        s.agentAccess === "actions"
        && getGlobalSetting("agentAccess") !== "actions"
        && s.confirmAgentActions !== true
      ) {
        throw new Error("Read & write access requires confirmation");
      }
      const previousAgentAccess = getGlobalSetting("agentAccess") ?? "off";
      if (
        previousAgentAccess === "off"
        && s.agentAccess !== "off"
        && s.agentMaskPersonalData === false
      ) {
        throw new Error("Personal-data masking starts on when enabling agent access");
      }
      saveGlobalSetting("agentAccess", s.agentAccess);
      if (previousAgentAccess === "off" && s.agentAccess !== "off") {
        saveGlobalSetting("agentMaskPersonalData", true);
        dataLog.info("Agent personal-data masking: on");
      }
      dataLog.info(`Agent access changed to: ${s.agentAccess}`);
    }

    if (s.agentMaskPersonalData !== undefined) {
      if (typeof s.agentMaskPersonalData !== "boolean") {
        throw new Error("Invalid agentMaskPersonalData");
      }
      if (
        s.agentMaskPersonalData === false
        && getGlobalSetting("agentMaskPersonalData") !== false
        && s.confirmAgentUnmask !== true
      ) {
        throw new Error("Disabling personal-data masking requires confirmation");
      }
      saveGlobalSetting("agentMaskPersonalData", s.agentMaskPersonalData);
      dataLog.info(`Agent personal-data masking: ${s.agentMaskPersonalData ? "on" : "off"}`);
    }
    if (changedKeys) dataLog.info(`Settings saved: ${changedKeys}`);
  });

  handle(IPC.getMcpSetup, () => getMcpSetup());

  handle(IPC.openUnsubscribeUrl, async (_event, url: unknown) => {
    await requirePro();
    if (!isString(url)) throw new Error("Invalid unsubscribe URL");
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("Invalid unsubscribe URL");
    await shell.openExternal(url);
  });

  // --- Shell ---

  handle(IPC.openExternal, (_event, url: unknown) => {
    if (!isString(url) || url.trim() === "") return;

    try {
      const parsed = new URL(url);
      if (["https:", "http:", "mailto:"].includes(parsed.protocol)) {
        shell.openExternal(url);
      }
    } catch {
      // Invalid URL, ignore
    }
  });
}
