import { vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerCaseTools } from "./cases";
import { sendEmail } from "../../main/services/email";

let recipient = "support@example.test";
vi.mock("../runtime", () => ({ hasWriteAccess: () => true, getSelectedMailbox: () => "box",
  requireSelectedMailbox: vi.fn(), withSelectedMailboxAction: (fn: Function) => fn("me@example.test") }));
vi.mock("../../main/credentials", () => ({ withCredentialAccount: (_: string, fn: Function) => fn() }));
vi.mock("../../main/services/vendorIds", () => ({ resolveActionVendors: () => [{ id: 7, root_domain: "example.test" }] }));
vi.mock("../../main/services/vendors", () => ({ getCompanyRelationship: () => ({
  references: [{ address: "me@example.test", accountReference: "C123" }], phoneSuffix: "482",
}), updateVendor: vi.fn(), getRequestContact: () => ({
  vendor: { id: 7, root_domain: "example.test" }, company: { email: recipient }, senders: [], receivedAddresses: [],
}) }));
vi.mock("../../main/services/settings", () => ({ requirePro: vi.fn(), getSetting: () => "Test" }));
vi.mock("../../main/services/cases", () => ({ queryGdprCases: () => [], createGdprCase: () => ({ id: 1 }),
  getGdprCaseById: () => ({ status: "active", nextAction: "reminder", recipientEmail: recipient,
    vendorDomain: "example.test", events: [], openedAt: 1700000000000, requestType: "access" }), insertGdprCaseEvent: vi.fn() }));
vi.mock("../../main/services/email", () => ({ sendEmail: vi.fn(async () => ({ success: true })) }));
vi.mock("../payload", () => ({ agentToolResult: (data: object) => data }));

it.each([
  ["send_privacy_request", { key: "box:example.test", requestType: "access" }],
  ["send_case_message", { id: "box:1", action: "reminder" }],
] as const)("%s requires a fresh approval if the recipient changes", async (name, args) => {
  vi.clearAllMocks();
  const registerTool = vi.fn();
  registerCaseTools({ registerTool } as unknown as McpServer, true);
  const call = registerTool.mock.calls.find(([tool]) => tool === name)![2];
  const invoke = (inputResponses = {}) => call({ mailbox: "box", ...args }, { mcpReq: { inputResponses } });
  async function approve() {
    const preview = await invoke();
    expect(JSON.stringify(preview.inputRequests)).toContain(recipient);
    return { [Object.keys(preview.inputRequests)[0]]: { action: "accept", content: { confirm: true } } };
  }
  recipient = "support@example.test";
  const stale = await approve();
  recipient = "privacy@example.test";
  await invoke(stale);
  expect(sendEmail).not.toHaveBeenCalled();
  const fresh = await approve();
  await invoke(fresh);
  await invoke(fresh);
  expect(sendEmail).toHaveBeenCalledTimes(1);
  expect(vi.mocked(sendEmail).mock.calls[0][0]).toBe(recipient);
  if (name === "send_privacy_request") {
    const body = vi.mocked(sendEmail).mock.calls[0][2];
    expect(body).toContain("C123");
    expect(body).toContain("482");
  }
});
