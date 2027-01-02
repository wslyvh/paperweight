import { loadCredentials } from "../credentials";
import { createGmailProvider } from "./gmail";
import { createImapProvider } from "./imap";
import { createMicrosoftProvider } from "./microsoft";
import { getSetting } from "../services/settings";
import type { AnalyzeOptions } from "@paperweight/analysis";
import type { EmailProvider } from "./types";

export async function getProvider(analysisOptions?: AnalyzeOptions): Promise<EmailProvider> {
  const creds = await loadCredentials();
  if (!creds) throw new Error("No credentials configured");

  const savedFolderIds = getSetting("syncFolderIds");
  let selectedFolderIds: string[] | undefined;
  if (savedFolderIds !== undefined) {
    const parsed: unknown = JSON.parse(savedFolderIds);
    if (
      !Array.isArray(parsed) ||
      parsed.length === 0 ||
      !parsed.every((folderId) => typeof folderId === "string" && folderId.length > 0)
    ) {
      throw new Error("Saved email folder selection is invalid");
    }
    selectedFolderIds = parsed;
  }

  if (creds.providerType === "gmail") {
    return createGmailProvider(analysisOptions, selectedFolderIds);
  } else if (creds.providerType === "imap") {
    return createImapProvider(analysisOptions, selectedFolderIds);
  } else if (creds.providerType === "microsoft") {
    return createMicrosoftProvider(analysisOptions, selectedFolderIds);
  }

  throw new Error(`Unknown provider type: ${creds.providerType}`);
}
