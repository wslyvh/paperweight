import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { withCredentialAccount } from "../../main/credentials";
import { resolveVendorIds } from "../../main/services/vendorIds";
import { BULK_MAIL_ACTIONS, MAX_BULK_MAIL, runBulkMail, prepareBulkMail } from "../../main/services/bulkMail";
import { createApprovals } from "../elicitation";
import { parseMailboxReference } from "../identifiers";
import { agentToolResult } from "../payload";
import { hasWriteAccess, requireSelectedMailbox, withSelectedMailboxAction, writeAccessError } from "../runtime";

export function registerBulkMail(server: McpServer) {
  const approvals = createApprovals();
  server.registerTool("bulk_mail", {
    description: "Unsubscribe, report spam or trash marketing mail after one approval. Use company keys from search_companies. Check each result before retrying.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    inputSchema: z.object({
      mailbox: z.string().trim().min(1).max(200),
      keys: z.array(z.string().trim().min(1).max(500)).min(1).max(MAX_BULK_MAIL),
      action: z.enum(BULK_MAIL_ACTIONS),
      trashAlso: z.boolean().default(false).describe("Also trash marketing mail after successful unsubscribe only."),
    }).strict(),
  }, async ({ mailbox, keys, action, trashAlso }, context) => {
    const approve = approvals(context);
    const guard = async () => {
      if (!(await hasWriteAccess())) throw new Error("Write access revoked");
      requireSelectedMailbox(mailbox);
    };
    if (!(await hasWriteAccess())) return await writeAccessError();
    try {
      requireSelectedMailbox(mailbox);
      const domains = keys.map(parseMailboxReference);
      const batch = prepareBulkMail(resolveVendorIds(domains), action, trashAlso);
      if (!batch.ids) return agentToolResult({ reason: batch.error }, true);
      const { ids, targets } = batch;
      const byId = new Map(ids.map((id, i) => [id, keys[i]]));
      return await withSelectedMailboxAction(async email => {
        const effect = {
          unsubscribe: "Send unsubscribe requests (may send email)" + (trashAlso ? " and also trash marketing mail after success" : ""),
          spam: "Report marketing mail as spam",
          trash: "Move marketing mail to trash",
        }[action];
        const approval = approve([mailbox, email, keys, ids, action, trashAlso, targets], {
          message: `Mailbox: ${email}\n${effect}?\nCompanies (${keys.length}):\n${domains.join("\n")}`,
          title: "Confirm mail action", description: "Apply to the listed companies.",
        });
        if (approval.kind === "input_required") return approval.result;
        if (approval.kind !== "confirmed") {
          return agentToolResult({ status: approval.kind, reason: "Explicit confirmation required." }, true);
        }
        const results = await withCredentialAccount(email, () => runBulkMail(ids, action, trashAlso, guard, undefined, targets));
        const items = results.map(({ id, status }) => ({ key: byId.get(id), status }));
        return agentToolResult({ mailbox, action, trashAlso, items });
      });
    } catch {
      return agentToolResult({ reason: "Could not complete the batch. Check the mailbox before retrying." }, true);
    }
  });
}
