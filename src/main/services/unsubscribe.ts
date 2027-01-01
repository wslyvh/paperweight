import { requirePro } from "./settings";
import { selectUnsubscribe, unsubscribeMethod, type UnsubscribeChoice, type UnsubscribeResult } from "@shared/unsubscribe";
import { PAPERWEIGHT_UNSUB_BODY, parseMailto } from "@shared/utils";
import { actionLog } from "../utils/log";
import { sendEmail } from "./email";
import {
  getAllUnsubscribeMethodsForVendor,
  markListUnsubscribed,
} from "./messages";

function httpUnsubscribeUrl(url: string): string | undefined {
  const trimmed = url.replace(/^<|>$/g, "").trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

async function executeRfc8058Unsubscribe(
  url: string,
): Promise<{ success: boolean; error?: string }> {
  if (!url.startsWith("https://")) {
    return { success: false, error: "One-click unsubscribe requires HTTPS." };
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual", // RFC 8058 endpoints must not redirect.
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    actionLog.info(`RFC 8058 unsubscribe POST: ${response.status}`);
    if (response.ok) return { success: true };
    return { success: false, error: `Server returned HTTP ${response.status}` };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    actionLog.error("RFC 8058 POST failed:", message);
    return { success: false, error: message };
  }
}

export function automaticTarget(vendorId: number) {
  return selectUnsubscribe(getAllUnsubscribeMethodsForVendor(vendorId), "automatic");
}

export async function unsubscribeVendor(
  vendorId: number,
  choice?: UnsubscribeChoice,
): Promise<UnsubscribeResult> {
  await requirePro();
  const methods = getAllUnsubscribeMethodsForVendor(vendorId);
  const entry = selectUnsubscribe(methods, choice);
  if (!entry) return { status: "not_available", remainingTargets: methods.length };

  const method = unsubscribeMethod(entry);
  if (method === "browser") {
    const url = httpUnsubscribeUrl(entry.url);
    if (!url) return { status: "not_available", remainingTargets: methods.length };
    return { status: "manual_required", method, url, remainingTargets: methods.length };
  }

  const result = method === "one_click"
    ? await executeRfc8058Unsubscribe(entry.url)
    : await unsubscribeByEmail(entry.url);
  if (!result.success) return { status: "failed", method, error: result.error };

  markListUnsubscribed(vendorId, entry.url);
  return {
    status: "unsubscribed",
    method,
    url: entry.url,
    remainingTargets: getAllUnsubscribeMethodsForVendor(vendorId).length,
  };
}

async function unsubscribeByEmail(url: string) {
  const { to, subject, body } = parseMailto(url);
  if (!to.includes("@")) return { success: false, error: "Invalid unsubscribe email address." };
  return sendEmail(to, subject, body || PAPERWEIGHT_UNSUB_BODY);
}
