import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { loadCredentials, withCredentialAccount } from "../../main/credentials";
import { requestDefaults, sendPrivacyRequest } from "../../main/services/gdprActions";
import { resolveActionVendors } from "../../main/services/vendorIds";
import { canAccountSend } from "../../shared/canAccountSend";
import { prepareBatch, runBatch } from "../../shared/gdpr/batch";
import { ancientAccountWarning } from "../../shared/gdpr/contact";
import { OUTBOUND_EMAIL_UNAVAILABLE_REASON, createApprovals, requestIdentifierNotice } from "../elicitation";
import { mailboxReference, parseMailboxReference } from "../identifiers";
import { agentToolResult } from "../payload";
import { hasWriteAccess, requireSelectedMailbox, withSelectedMailboxAction, writeAccessError } from "../runtime";

export function registerBulkRequests(server: McpServer) {
  const approvals = createApprovals();
  server.registerTool("send_bulk_privacy_requests", {
    description: "Send individual access or deletion requests after one approval. Use company keys from the selected mailbox. Check each result before retrying. Never resend an unrecorded email.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    inputSchema: z.object({
      mailbox: z.string().trim().min(1).max(200),
      keys: z.array(z.string().trim().min(1).max(500)).min(1).max(50),
      requestType: z.enum(["access", "deletion"]),
    }).strict(),
  }, async ({ mailbox, keys, requestType }, context) => {
    const approve = approvals(context);
    const guard = async () => {
      if (!(await hasWriteAccess())) throw new Error("Write access revoked");
      requireSelectedMailbox(mailbox);
    };
    if (!(await hasWriteAccess())) return await writeAccessError();
    try {
      requireSelectedMailbox(mailbox);
      const domains = keys.map(key => parseMailboxReference(key));
      return await withSelectedMailboxAction(email => withCredentialAccount(email, async () => {
        const credentials = await loadCredentials();
        if (!credentials || !canAccountSend({ providerType: credentials.providerType, server: credentials.imap })) {
          return agentToolResult({ reason: "Connect a sending account in Settings first." }, true);
        }
        const vendors = resolveActionVendors(domains);
        const rows = await prepareBatch(vendors, requestType, (id, key, type) => requestDefaults(id, key, type, email));
        const ready = rows.filter(row => !row.status);
        let results = rows;
        if (ready.length) {
          const message = [
            `Send ${ready.length} ${requestType} requests individually from ${email}?`,
            requestType === "deletion" && "Deletion may permanently remove accounts and data.",
            ...ready.map(({ vendor, request }) => [
              `${vendor.root_domain} → ${request!.recipient}`,
              request!.requester !== email && `Account: ${request!.requester} (reveals your connected address)`,
              requestIdentifierNotice(request!),
              ancientAccountWarning(vendor),
            ].filter(Boolean).join(" · ")),
          ].filter(Boolean).join("\n");
          const approval = approve([mailbox, email, requestType, domains,
            rows.map(row => [row.status, row.request, row.vendor.name])], {
            message, title: "Send emails", description: "Confirm this list of recipients.",
          });
          if (approval.kind === "input_required") return approval.result;
          if (approval.kind !== "confirmed") {
            return agentToolResult({ status: approval.kind,
              reason: approval.kind === "unavailable" ? OUTBOUND_EMAIL_UNAVAILABLE_REASON : undefined }, true);
          }
          results = await runBatch(rows, request => sendPrivacyRequest(request, email, async () => "confirmed"),
            false, guard);
        }
        return agentToolResult({ mailbox, requestType, items: results.map((row, i) => ({
          key: keys[i], status: row.status, caseId: row.caseId ? mailboxReference(row.caseId, mailbox) : undefined,
          messageId: row.recovery?.messageId, recoveryId: row.recovery?.recoveryId, recordOnly: row.recovery ? true : undefined,
        })) });
      }));
    } catch {
      return agentToolResult({ reason: "Could not complete the batch. Check Sent and cases before retrying." }, true);
    }
  });
}
