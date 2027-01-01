import { companyKey } from "../companyKey";
import type { GdprRequestType, Vendor, PrivacyRequest, RequestDefaults, PrivacyRequestResult } from "../types";
import { validAddress } from "./contact";

export interface BatchRow {
  vendor: Vendor;
  request?: PrivacyRequest;
  status?: string;
  caseId?: number;
  recovery?: { messageId?: string; recoveryId?: string };
}

export async function prepareBatch(
  vendors: Vendor[], type: GdprRequestType,
  defaults: (id: number, key: string, type: GdprRequestType) => RequestDefaults | Promise<RequestDefaults>,
  checkMailbox = () => {},
): Promise<BatchRow[]> {
  const seen = new Set<string>();
  const prepared: BatchRow[] = [];
  for (const vendor of vendors) {
    checkMailbox();
    const key = companyKey(vendor);
    const row: BatchRow = { vendor };
    prepared.push(row);
    try {
      const { request, active } = await defaults(vendor.id, key, type);
      row.request = request;
      const { requester, recipient } = request;
      const pair = `${recipient}:${requester}`.toLowerCase();
      if (active) row.status = "Request already open";
      else if (!recipient) row.status = "No usable email. Review manually.";
      else if (!validAddress(requester)) row.status = "Check account email";
      else if (seen.has(pair)) row.status = "Duplicate request";
      else seen.add(pair);
    } catch {
      row.status = "Could not prepare request";
    }
  }
  return prepared;
}

export async function runBatch(
  rows: BatchRow[],
  send: (request: PrivacyRequest, recovery?: BatchRow["recovery"]) => Promise<PrivacyRequestResult>,
  done = false,
  checkMailbox: () => void | Promise<void> = () => {},
  progress: (index: number, total: number) => void = () => {},
): Promise<BatchRow[]> {
  const updated = rows.map(row => ({ ...row }));
  const pending = updated.filter(row => done ? row.recovery : !row.status);
  let stopped = false;
  for (const [i, next] of pending.entries()) {
    if (!next.request) continue;
    if (stopped) {
      next.status = "Skipped · mailbox unavailable";
      continue;
    }
    progress(i + 1, pending.length);
    try { await checkMailbox(); } catch {
      stopped = true;
      if (!done) next.status = "Skipped · mailbox unavailable";
      continue;
    }
    try {
      const result = await send(next.request, next.recovery);
      if (result.status === "sent") {
        next.caseId = result.caseId;
        next.status = "Sent · case opened";
        next.recovery = undefined;
      } else if (result.status === "sent_case_failed") {
        next.status = "Sent · case not recorded";
        next.recovery = { messageId: result.messageId, recoveryId: result.recoveryId };
      } else if (result.status === "active_case_exists") {
        next.status = "Request already open";
        next.recovery = undefined;
      } else if (done) {
        next.recovery = undefined;
        next.status = "Already sent. Check Sent and cases. Do not resend.";
      } else {
        next.status = "Send failed";
        stopped = !!result.mailboxUnavailable;
      }
    } catch {
      try { await checkMailbox(); } catch { stopped = true; }
      if (!done) next.status = stopped ? "Mailbox changed" : "Check sent mail before retrying";
    }
    if (!done && !stopped && i + 1 < pending.length) {
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }
  return updated;
}
