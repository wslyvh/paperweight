import { vi } from "vitest";
import { prepareBatch, runBatch } from "./batch";
import type { Vendor } from "../types";

it("skips duplicates, open cases and missing contacts, stops on mailbox failure", async () => {
  const vendors = [1,2,3,4,5,6].map(id => ({ id, root_domain: `${id}.test` } as Vendor));
  const rows = await prepareBatch(vendors, "access", async (vendorId, companyKey, requestType) => ({
    active: vendorId === 3,
    request: { vendorId, companyKey, requestType, language: "en", userName: "", requester: "me@example.test",
      recipient: vendorId === 4 ? "" : `privacy@${vendorId === 2 ? 1 : vendorId}.test` },
  }));
  const send = vi.fn().mockResolvedValueOnce({ status: "sent_case_failed", messageId: "m" })
    .mockResolvedValueOnce({ status: "failed", mailboxUnavailable: true });
  const results = await runBatch(rows, send);
  expect(send.mock.calls.map(([r]) => r.vendorId)).toEqual([1,5]);
  expect(results.map(r => r.status)).toEqual(["Sent · case not recorded", "Duplicate request", "Request already open",
    "No usable email. Review manually.", "Send failed", "Skipped · mailbox unavailable"]);
  const record = vi.fn().mockResolvedValue({ status: "sent", caseId: 7 });
  const recovered = await runBatch(results, record, true);
  expect(record).toHaveBeenCalledExactlyOnceWith(rows[0].request, { messageId: "m" });
  expect(recovered[0].caseId).toBe(7);
  const [expired] = await runBatch(results, async () => ({ status: "failed" }), true);
  expect(expired.recovery).toBeUndefined();
  expect(expired.status).toContain("Do not resend");
});
