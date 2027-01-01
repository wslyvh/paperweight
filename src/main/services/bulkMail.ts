import { MARKETING_ACTION_TYPES } from "@shared/types";
import { isUnsubscribeEntry, unsubscribeMethod } from "@shared/unsubscribe";
import { spamVendorMessages, trashVendorMessages } from "./account";
import { automaticTarget, unsubscribeVendor } from "./unsubscribe";
import { canTargetVendors, INVALID_MAIL_TARGET } from "./vendorIds";

export const BULK_MAIL_ACTIONS = ["unsubscribe", "spam", "trash"] as const;
export const MAX_BULK_MAIL = 50;

const INVALID_SELECTION = "Use distinct, current companies from the selected mailbox.";

function validateBulkMail(selection: unknown, action: unknown, trashAlso: unknown) {
  const kind = BULK_MAIL_ACTIONS.find(value => value === action);
  if (!kind) return { error: "Invalid mail action." };
  if (typeof trashAlso !== "boolean" || (trashAlso && kind !== "unsubscribe")) {
    return { error: "trashAlso is only valid for unsubscribe." };
  }
  if (!Array.isArray(selection) || !selection.length || selection.length > MAX_BULK_MAIL) {
    return { error: INVALID_SELECTION };
  }
  const ids = new Set<number>();
  for (const id of selection) {
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) return { error: INVALID_SELECTION };
    ids.add(id);
  }
  return { ids: [...ids], action: kind, trashAlso };
}

export function prepareBulkMail(selection: unknown, action: unknown, trashAlso: unknown) {
  const batch = validateBulkMail(selection, action, trashAlso);
  if (!batch.ids) return batch;
  if (!canTargetVendors(batch.ids)) return { error: INVALID_MAIL_TARGET };
  const targets = batch.action === "unsubscribe" ? batch.ids.map(automaticTarget) : undefined;
  return { ...batch, targets };
}

export async function runBulkMail(
  selection: unknown,
  requestedAction: unknown,
  requestedTrashAlso: unknown,
  checkMailbox: () => void | Promise<void>,
  onProgress?: (current: number) => void,
  approvedTargets?: unknown,
): Promise<{ id: number; status: string }[]> {
  const batch = validateBulkMail(selection, requestedAction, requestedTrashAlso);
  if (!batch.ids) throw new Error(batch.error);
  const { ids, action, trashAlso } = batch;
  const targets = Array.isArray(approvedTargets) ? approvedTargets : [];
  if (action === "unsubscribe" && (targets.length !== ids.length || targets.some(target =>
    target !== undefined && (!isUnsubscribeEntry(target) || unsubscribeMethod(target) === "browser")
  ))) throw new Error("Invalid unsubscribe targets.");
  // Stop permanently on a mailbox change, keeping earlier results intact.
  const results = ids.map(id => ({ id, status: "mailbox_changed" }));
  let throttle = false;
  for (const [index, row] of results.entries()) {
    // Pace SMTP attempts (even failed sends), not one-click POSTs.
    if (throttle) {
      await new Promise(resolve => setTimeout(resolve, 300));
      throttle = false;
    }
    try { await checkMailbox(); } catch { break; }
    if (index === 0 && !canTargetVendors(ids)) throw new Error(INVALID_MAIL_TARGET);
    onProgress?.(index + 1);
    row.status = "failed";
    try {
      if (action === "unsubscribe") {
        const target = targets[index];
        if (!target) {
          row.status = "not_available";
          continue;
        }
        const result = await unsubscribeVendor(row.id, target);
        throttle = result.method === "email";
        if (result.status !== "unsubscribed") {
          row.status = result.status;
          continue;
        }
        if (!trashAlso) {
          row.status = "completed";
          continue;
        }
        row.status = "unsubscribed_trash_failed";
        try { await checkMailbox(); } catch { break; }
      }
      const result = action === "spam"
        ? await spamVendorMessages(row.id)
        : await trashVendorMessages(row.id, [...MARKETING_ACTION_TYPES]);
      if (result.success) row.status = "completed";
    } catch {
      // Keep the failure for this step and continue with the next vendor.
    }
  }
  return results;
}