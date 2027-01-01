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
  return {
    providerType: account?.providerType === "gmail" || account?.providerType === "microsoft" || account?.providerType === "imap" ? account.providerType : "none",
    ...getLaunchSettings(),
    userName: hasAccount ? (getSetting("userName") ?? "") : "",
    colorTheme: colorTheme === "silk" ? "silk" : "dim",
    agentAccess:
      agentAccess === "read" || agentAccess === "actions"
        ? agentAccess
        : "off",
    agentMaskPersonalData: getGlobalSetting("agentMaskPersonalData") !== false,
    closeToTray: isTrayAvailable() ? getGlobalSetting("closeToTray") !== false : undefined,
  };
}
