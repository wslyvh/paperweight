import { createHash, randomBytes } from "node:crypto";
import type { EmailProvider, EmailMessage, EmailConnection } from "./types";
import type { EmailFolder } from "@shared/types";
import { loadCredentials, saveCredentials } from "../credentials";
import { buildRfc822Message, runLoopbackAuth } from "./utils";
import { analyzeMessage, deliveryFailure } from "@paperweight/analysis";
import type { AnalyzeOptions, RawMessage } from "@paperweight/analysis";
import { BODY_TEXT_MAX_LENGTH } from "@shared/config";
import { headerRecord } from "@shared/utils";
import { syncLog, authLog } from "../utils/log";

// Injected at build time via electron-vite define.
// Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET env vars before building.
declare const __GOOGLE_CLIENT_ID__: string;
declare const __GOOGLE_CLIENT_SECRET__: string;
const CLIENT_ID = __GOOGLE_CLIENT_ID__;
const CLIENT_SECRET = __GOOGLE_CLIENT_SECRET__;

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

const SCOPES_MODIFY =
  "https://www.googleapis.com/auth/gmail.modify";
const SYSTEM_LABEL_NAMES: Record<string, string> = {
  INBOX: "Inbox",
  SENT: "Sent",
  DRAFT: "Drafts",
  SPAM: "Spam",
  TRASH: "Trash",
  STARRED: "Starred",
  IMPORTANT: "Important",
  UNREAD: "Unread",
  CATEGORY_PERSONAL: "Primary",
  CATEGORY_SOCIAL: "Social",
  CATEGORY_PROMOTIONS: "Promotions",
  CATEGORY_UPDATES: "Updates",
  CATEGORY_FORUMS: "Forums",
};

// --- OAuth ---

export async function startLoopbackAuth(
  openInBrowser = true
): Promise<{ success: boolean; error?: string }> {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    const missing = [!CLIENT_ID && "GOOGLE_CLIENT_ID", !CLIENT_SECRET && "GOOGLE_CLIENT_SECRET"].filter(Boolean).join(" and ");
    authLog.error(`Gmail auth aborted: ${missing} not set at build time`);
    return {
      success: false,
      error: `Missing env variables: ${missing}. See README for setup instructions.`,
    };
  }
  try {
    const scopes = SCOPES_MODIFY;
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { code, redirectUri } = await runLoopbackAuth(
      "http://127.0.0.1",
      (redirectUri) => {
        const authUrl = new URL(GOOGLE_AUTH_URL);
        authUrl.searchParams.set("client_id", CLIENT_ID);
        authUrl.searchParams.set("redirect_uri", redirectUri);
        authUrl.searchParams.set("response_type", "code");
        authUrl.searchParams.set("scope", scopes);
        authUrl.searchParams.set("access_type", "offline");
        authUrl.searchParams.set("prompt", "consent");
        authUrl.searchParams.set("code_challenge", challenge);
        authUrl.searchParams.set("code_challenge_method", "S256");
        return authUrl.toString();
      },
      openInBrowser
    );

    const response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      return {
        success: false,
        error: `Token exchange failed (${response.status}): ${text}`,
      };
    }

    const data = await response.json();

    if (data.error) {
      return {
        success: false,
        error: `${data.error}: ${data.error_description || ""}`,
      };
    }

    if (data.access_token) {
      await saveCredentials({
        providerType: "gmail",
        gmail: {
          accessToken: data.access_token,
          refreshToken: data.refresh_token || "",
          expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
        },
      });
      return { success: true };
    }

    return { success: false, error: "No access token in response" };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// --- Token management ---

async function getValidAccessToken(): Promise<string> {
  const creds = await loadCredentials();
  if (!creds?.gmail) throw new Error("No Gmail credentials stored");

  if (Date.now() < creds.gmail.expiresAt - 60_000) {
    return creds.gmail.accessToken;
  }

  // Refresh the token
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: creds.gmail.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token refresh failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  if (data.access_token) {
    creds.gmail.accessToken = data.access_token;
    creds.gmail.expiresAt = Date.now() + (data.expires_in || 3600) * 1000;
    await saveCredentials(creds);
    return data.access_token;
  }

  const errDetail = data.error_description || data.error || "Unknown error";
  throw new Error(`Failed to refresh access token: ${errDetail}`);
}

// --- Gmail API helpers ---

async function gmailApiFetch(
  path: string,
  params?: Record<string, string | string[]>
): Promise<unknown> {
  const token = await getValidAccessToken();
  const url = new URL(`${GMAIL_API_BASE}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) {
        for (const val of v) url.searchParams.append(k, val);
      } else {
        url.searchParams.set(k, v);
      }
    }
  }

  const response = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gmail API error (${response.status}): ${text}`);
  }

  return response.json();
}

async function gmailApiPost(
  path: string,
  body?: Record<string, unknown>
): Promise<unknown> {
  const token = await getValidAccessToken();
  const url = `${GMAIL_API_BASE}${path}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gmail API error (${response.status}): ${text}`);
  }

  return response.json();
}

// --- Profile ---

export async function fetchGmailProfileEmail(
  accessToken: string
): Promise<string | undefined> {
  try {
    const resp = await fetch(`${GMAIL_API_BASE}/profile`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      authLog.error("Gmail profile fetch failed");
      return undefined;
    }
    const profile = await resp.json() as { emailAddress?: string };
    if (!profile.emailAddress) {
      authLog.error("Gmail profile response missing emailAddress");
    }
    return profile.emailAddress;
  } catch {
    authLog.error("Gmail profile fetch failed");
    return undefined;
  }
}

// --- Message parsing ---

function parseEmailAddress(raw: string): { name: string; email: string } {
  const match = raw.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, "").trim(),
      email: match[2].toLowerCase(),
    };
  }
  // Handle bare angle-bracketed address with no display name: <email@domain.com>
  const bareMatch = raw.match(/^<([^>]+)>$/);
  if (bareMatch) {
    return { name: "", email: bareMatch[1].toLowerCase() };
  }
  const emailMatch = raw.match(/[^\s<>]+@[^\s<>]+/);
  return { name: "", email: emailMatch ? emailMatch[0].toLowerCase() : raw.toLowerCase().trim() };
}

function base64UrlDecode(str: string): string {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64").toString("utf-8");
}

type MimePart = {
  headers?: { name: string; value: string }[];
  mimeType: string;
  body?: { data?: string };
  parts?: MimePart[];
};

function extractPartByMime(parts: MimePart[], mime: string): string {
  for (const part of parts) {
    if (part.mimeType === mime && part.body?.data) {
      return base64UrlDecode(part.body.data);
    }
    if (part.parts) {
      const result = extractPartByMime(part.parts, mime);
      if (result) return result;
    }
  }
  return "";
}

interface GmailHistoryEntry {
  id: string;
  messagesDeleted?: Array<{ message: { id: string } }>;
  // A message gaining the TRASH/SPAM label is a removal from our all-mail scope.
  labelsAdded?: Array<{ message: { id: string }; labelIds?: string[] }>;
}

interface GmailHistoryResponse {
  history?: GmailHistoryEntry[];
  historyId: string;
  nextPageToken?: string;
}

interface GmailRawMessage {
  id: string;
  snippet: string;
  internalDate: string;
  sizeEstimate?: number;
  payload: {
    headers: Array<{ name: string; value: string }>;
    mimeType: string;
    body?: { data?: string };
    parts?: MimePart[];
  };
}

async function parseGmailMessage(
  msg: GmailRawMessage,
  analysisOptions?: AnalyzeOptions,
): Promise<EmailMessage> {
  const headers = msg.payload.headers;
  const getHeader = (name: string): string =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ||
    "";

  const fromRaw = getHeader("From");
  const { name: senderName, email: senderEmail } = parseEmailAddress(fromRaw);

  let bodyText = "";
  let bodyHtml = "";
  if (msg.payload.parts) {
    bodyText = extractPartByMime(msg.payload.parts, "text/plain");
    bodyHtml = extractPartByMime(msg.payload.parts, "text/html");
  } else if (msg.payload.body?.data) {
    const decoded = base64UrlDecode(msg.payload.body.data);
    if (msg.payload.mimeType === "text/html") {
      bodyHtml = decoded;
    } else {
      bodyText = decoded;
    }
  }

  // Lossless: ordered [name, value] pairs, duplicates preserved. The same pairs
  // feed the engine, so stored headers and analyzed headers can't diverge.
  const pairs = headers.map((h): [string, string] => [h.name, h.value]);
  const raw: RawMessage = { headers: headerRecord(pairs) };
  if (bodyText) raw.text = bodyText;
  if (bodyHtml) raw.html = bodyHtml;
  const analysis = await analyzeMessage(raw, {
    ...analysisOptions,
    maxTextLength: BODY_TEXT_MAX_LENGTH,
  });

  const parts = msg.payload.parts ?? [];
  const report = extractPartByMime(parts, "message/delivery-status");
  const original = parts.find(p => p.mimeType === "message/rfc822");
  const originalHeaders = original?.parts?.[0]?.headers?.map(h => `${h.name}: ${h.value}`).join("\n")
    || extractPartByMime(parts, "text/rfc822-headers") || extractPartByMime(parts, "message/rfc822");
  const internalDate = parseInt(msg.internalDate, 10);
  const date = !isNaN(internalDate)
    ? internalDate
    : (() => {
      const t = new Date(getHeader("Date")).getTime();
      return !isNaN(t) && t > 946684800000 ? t : Date.now();
    })();

  return {
    id: msg.id,
    date,
    subject: getHeader("Subject"),
    snippet: msg.snippet,
    senderEmail,
    senderName,
    headersJson: JSON.stringify(pairs),
    deliveryFailure: report ? deliveryFailure(report, originalHeaders, getHeader("In-Reply-To")) : undefined,
    sizeBytes: msg.sizeEstimate ?? 0,
    analysis,
    bodyTruncated: analysis.textTruncated || undefined,
  };
}

// --- Provider ---

export function createGmailProvider(
  analysisOptions?: AnalyzeOptions,
  selectedFolderIds?: string[],
): EmailProvider {
  return {
    type: "gmail",

    async connect(): Promise<EmailConnection> {
      const token = await getValidAccessToken();
      const email = await fetchGmailProfileEmail(token);

      return {
        type: "gmail-oauth",
        email: email || "",
      };
    },

    async isAuthenticated(): Promise<boolean> {
      const creds = await loadCredentials();
      return !!creds?.gmail?.accessToken;
    },

    async listFolders(): Promise<EmailFolder[]> {
      const result = await gmailApiFetch("/labels") as {
        labels?: Array<{ id: string; name: string; type: "system" | "user" }>;
      };
      return (result.labels ?? [])
        .filter((label) => label.type === "user" || label.type === "system")
        .map((label) => ({
          id: label.id,
          name: SYSTEM_LABEL_NAMES[label.id] ?? label.name,
          defaultSelected: label.id !== "SPAM" && label.id !== "TRASH",
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    async listMessages(
      since: Date,
      until?: Date,
      pageToken?: string,
      onProgress?: (fetched: number, estimatedTotal?: number) => void
    ): Promise<{ messages: EmailMessage[]; nextPageToken?: string }> {
      const afterEpoch = Math.floor(since.getTime() / 1000);

      const folders = selectedFolderIds;
      let folderIndex = 0;
      let providerPageToken: string | undefined;
      if (folders && pageToken) {
        try {
          const cursor = JSON.parse(pageToken) as {
            folderIndex?: number;
            pageToken?: string;
          };
          if (
            Number.isInteger(cursor.folderIndex) &&
            (cursor.folderIndex ?? -1) >= 0 &&
            (cursor.folderIndex ?? Number.MAX_SAFE_INTEGER) < folders.length
          ) {
            folderIndex = cursor.folderIndex!;
            providerPageToken = cursor.pageToken;
          }
        } catch {
          // A legacy Gmail page token is not valid for a configured folder scan.
        }
      } else if (!folders) {
        providerPageToken = pageToken;
      }

      let listResult: {
        messages?: Array<{ id: string }>;
        nextPageToken?: string;
        resultSizeEstimate?: number;
      } | undefined;
      let activeFolder: string | undefined;
      while (true) {
        const params: Record<string, string | string[]> = { maxResults: "50" };
        const qParts: string[] = [];
        if (afterEpoch > 0) qParts.push(`after:${afterEpoch}`);
        if (until) qParts.push(`before:${Math.floor(until.getTime() / 1000)}`);
        if (qParts.length > 0) params.q = qParts.join(" ");
        if (providerPageToken) params.pageToken = providerPageToken;
        if (folders) {
          activeFolder = folders[folderIndex];
          params.labelIds = [activeFolder];
          if (activeFolder === "SPAM" || activeFolder === "TRASH") {
            params.includeSpamTrash = "true";
          }
        }

        listResult = await gmailApiFetch("/messages", params) as typeof listResult;
        if (!folders || listResult?.nextPageToken || folderIndex >= folders.length - 1) {
          break;
        }
        folderIndex++;
        providerPageToken = undefined;
      }

      if (!listResult?.messages || listResult.messages.length === 0) {
        const nextPageToken = folders
          ? listResult?.nextPageToken
            ? JSON.stringify({ folderIndex, pageToken: listResult.nextPageToken })
            : folderIndex < folders.length - 1
              ? JSON.stringify({ folderIndex: folderIndex + 1 })
              : undefined
          : listResult?.nextPageToken;
        return { messages: [], nextPageToken };
      }

      const estimatedTotal = listResult.resultSizeEstimate;
      const emailMessages: EmailMessage[] = [];

      for (const msgRef of listResult.messages) {
        try {
          const msg = await gmailApiFetch(`/messages/${msgRef.id}`, {
            format: "full",
          }) as GmailRawMessage;

          emailMessages.push(await parseGmailMessage(msg, analysisOptions));
          onProgress?.(emailMessages.length, estimatedTotal);
        } catch {
          syncLog.error("Failed to fetch Gmail message");
        }
      }

      const nextPageToken = folders
        ? listResult.nextPageToken
          ? JSON.stringify({ folderIndex, pageToken: listResult.nextPageToken })
          : folderIndex < folders.length - 1
            ? JSON.stringify({ folderIndex: folderIndex + 1 })
            : undefined
        : listResult.nextPageToken;
      return {
        messages: emailMessages,
        nextPageToken,
      };
    },

    async trashMessage(messageId: string): Promise<void> {
      await gmailApiPost(`/messages/${messageId}/trash`);
    },

    async markAsSpam(messageId: string): Promise<void> {
      await gmailApiPost(`/messages/${messageId}/modify`, {
        addLabelIds: ["SPAM"],
        removeLabelIds: ["INBOX"],
      });
    },

    async sendEmail(to: string, subject: string, body: string, inReplyTo?: string): Promise<string | undefined> {
      const token = await getValidAccessToken();
      const from = await fetchGmailProfileEmail(token);
      // Gmail rejects messages with an empty From; fail loudly so the renderer
      // gets a clear error instead of a confusing "header invalid" from the API.
      if (!from) throw new Error("Could not resolve sender address from Gmail profile");
      const raw = buildRfc822Message(from, to, subject, body, inReplyTo);
      const encoded = Buffer.from(raw, "utf-8").toString("base64url");
      const sent = await gmailApiPost("/messages/send", { raw: encoded }) as { id?: string };
      // Read the Message-ID back from the sent message — Gmail assigns it
      // server-side, so what we sent is not what went out.
      if (!sent?.id) return undefined;
      try {
        const meta = await gmailApiFetch(`/messages/${sent.id}`, {
          format: "metadata",
          metadataHeaders: "Message-ID",
        }) as { payload?: { headers?: Array<{ name: string; value: string }> } };
        return meta.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value;
      } catch {
        return undefined;
      }
    },

    // --- Removal tracking (History API) ---
    // historyId is a mailbox-wide version cursor (not a date), so removals of messages of
    // any age are reported, as long as the cursor is within Gmail's retention (~1 week of
    // inactivity → 404 → re-baseline). Adds come from the date-range listMessages() path,
    // so this consumes removals only: permanent deletions and TRASH/SPAM label additions.

    async getRemovalCursor(): Promise<string | undefined> {
      try {
        const profile = await gmailApiFetch("/profile") as { historyId?: string };
        return profile.historyId;
      } catch {
        return undefined;
      }
    },

    async listRemovals(cursor: string): Promise<{
      removedIds: string[];
      nextCursor: string;
    } | null> {
      const removedIds = new Set<string>();
      let pageToken: string | undefined;
      let nextCursor = cursor;

      try {
        // eslint-disable-next-line no-constant-condition
        while (true) {
          // No labelId filter → all-mail (matches the add path's scope).
          const params: Record<string, string> = { startHistoryId: cursor };
          if (pageToken) params.pageToken = pageToken;

          const result = await gmailApiFetch("/history", params) as GmailHistoryResponse;

          // Always update to the latest historyId returned, even if history array is empty
          nextCursor = result.historyId;

          // Adds come from the date-range path, so collect removals only: permanent
          // deletions and messages that gained the TRASH or SPAM label.
          for (const entry of result.history ?? []) {
            for (const item of entry.messagesDeleted ?? []) {
              removedIds.add(item.message.id);
            }
            for (const item of entry.labelsAdded ?? []) {
              if (item.labelIds?.some((l) => l === "TRASH" || l === "SPAM")) {
                removedIds.add(item.message.id);
              }
            }
          }

          if (result.nextPageToken) {
            pageToken = result.nextPageToken;
          } else {
            break;
          }
        }
      } catch (err) {
        // Gmail returns 404 when the historyId is too old (typically > 7 days of inactivity)
        if (err instanceof Error && err.message.includes("404")) return null;
        throw err;
      }

      return { removedIds: Array.from(removedIds), nextCursor };
    },

    async disconnect(): Promise<void> {
      // Nothing to clean up for Gmail API
    },
  };
}
