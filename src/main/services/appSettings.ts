import type { Settings } from "@shared/types";
import { getLaunchSettings } from "./autoLaunch";
import { getActiveEmail, listAccounts } from "../credentials";
import { getGlobalSetting } from "./globalSettings";
import { getSetting } from "./settings";
import { isTrayAvailable } from "../windowLifecycle";

/** App settings for the renderer. Safe to call before an account is registered. */
export function buildAppSettings(): Settings {
  const hasAccount = !!getActiveEmail();
  const account = hasAccount ? listAccounts().find((entry) => entry.email === getActiveEmail()) : undefined;
  const colorTheme = getGlobalSetting("colorTheme");
  const agentAccess = getGlobalSetting("agentAccess");
  const storedFolderIds = hasAccount ? getSetting("syncFolderIds") : undefined;
  const syncFolderIds = storedFolderIds === undefined
    ? undefined
    : JSON.parse(storedFolderIds) as string[];
  return {
    providerType: account?.providerType === "gmail" || account?.providerType === "microsoft" || account?.providerType === "imap" ? account.providerType : "none",
    ...getLaunchSettings(),
    userName: hasAccount ? (getSetting("userName") ?? "") : "",
    syncFolderIds,
    colorTheme: colorTheme === "silk" ? "silk" : "dim",
    agentAccess:
      agentAccess === "read" || agentAccess === "actions"
        ? agentAccess
        : "off",
    agentMaskPersonalData: getGlobalSetting("agentMaskPersonalData") !== false,
    closeToTray: isTrayAvailable() ? getGlobalSetting("closeToTray") !== false : undefined,
  };
}
