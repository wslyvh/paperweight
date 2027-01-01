import Database from "better-sqlite3";
import { vi } from "vitest";
import { hasWriteAccess } from "../runtime";
import { McpServer, InMemoryTransport } from "@modelcontextprotocol/server";
import { registerBulkRequests } from "./bulkRequests";
import { sendPrivacyRequest } from "../../main/services/gdprActions";

vi.mock("../payload", () => ({ agentToolResult: (data: object) => ({ ...data, content: [{ type: "text", text: JSON.stringify(data) }] }) }));
vi.mock("../runtime", () => ({ hasWriteAccess: vi.fn(async () => true), requireSelectedMailbox: vi.fn(),
  getSelectedMailbox: () => "box", withSelectedMailboxAction: (fn: Function) => fn("me@example.test") }));
vi.mock("../../main/credentials", () => ({ loadCredentials: () => ({providerType: "gmail"}),
  withCredentialAccount: (_: string, fn: Function) => fn() }));
const db = new Database(":memory:");
db.exec(`CREATE TABLE vendors(id INTEGER PRIMARY KEY, root_domain TEXT UNIQUE, name TEXT, last_seen INTEGER, message_count INTEGER);
  INSERT INTO vendors VALUES (1, 'a.test', 'Alpha', 1, 5), (2, 'b.test', 'Beta', NULL, 1)`);
afterAll(() => db.close());
vi.mock("../../main/db", () => ({ getDb: () => db }));
vi.mock("../../main/services/gdprActions", () => ({
  requestDefaults: (vendorId: number, companyKey: string, requestType: string) => ({ active: false,
    request: { vendorId, companyKey, requestType, requester: "me@example.test", recipient: `privacy@${companyKey}`,
      ...(vendorId === 1 ? { reference: "REF-4821" } : { phoneSuffix: "654" }) } }),
  sendPrivacyRequest: vi.fn(async () => ({ status: "sent", caseId: 42 })),
}));

const registerTool = vi.fn();
registerBulkRequests({ registerTool } as unknown as McpServer);
const call = registerTool.mock.calls[0][2];
const input = { mailbox: "box", keys: ["box:a.test", "box:b.test"], requestType: "access" };
const accept = (key: string) => ({ mcpReq: { inputResponses: { [key]: { action: "accept", content: { confirm: true } } } } });
beforeEach(() => vi.clearAllMocks());

it("discloses identifiers per recipient without exposing their values in the approval", async () => {
  const preview = await call(input, { mcpReq: {} });
  const [key] = Object.keys(preview.inputRequests);
  const message: string = preview.inputRequests[key].params.message;
  const lines = message.split("\n");
  const first = lines.find(line => line.includes("privacy@a.test"));
  const second = lines.find(line => line.includes("privacy@b.test"));
  expect(first).toContain("Includes account reference.");
  expect(first).not.toContain("phone");
  expect(second).toContain("Includes last three phone digits.");
  expect(second).not.toContain("reference");
  expect(message).not.toMatch(/REF-4821|654/);
  expect(sendPrivacyRequest).not.toHaveBeenCalled();
});

it("keeps old-account warnings and rejects approval if a company is renamed", async () => {
  const preview = await call(input, { mcpReq: {} });
  expect(JSON.stringify(preview)).toContain("years ago");
  const [key] = Object.keys(preview.inputRequests);
  db.exec("UPDATE vendors SET name = 'Renamed' WHERE id = 1");
  try {
    await call(input, accept(key));
    db.exec("UPDATE vendors SET name = 'Alpha' WHERE id = 1");
    await call(input, accept(key));
    expect(sendPrivacyRequest).not.toHaveBeenCalled();
  } finally { db.exec("UPDATE vendors SET name = 'Alpha' WHERE id = 1"); }
});

it("stops the approved batch when write access is revoked after one send", async () => {
  const preview = await call(input, { mcpReq: {} });
  const [key] = Object.keys(preview.inputRequests);
  vi.mocked(hasWriteAccess).mockImplementation(async () => !vi.mocked(sendPrivacyRequest).mock.calls.length);
  try {
    await call(input, accept(key));
    expect(sendPrivacyRequest).toHaveBeenCalledTimes(1);
  } finally { vi.mocked(hasWriteAccess).mockReset(); }
});

it("serves bulk approval through the MCP transport", async () => {
  const server = new McpServer({ name: "batch-test", version: "1" });
  registerBulkRequests(server);
  const [client, transport] = InMemoryTransport.createLinkedPair();
  const prompts: string[] = [];
  await server.connect(transport);
  await client.start();
  let id = 0;
  const rpc = (method: string, params: Record<string, unknown>) => new Promise<Record<string, unknown>>((resolve, reject) => {
    client.onmessage = msg => {
      if ("method" in msg && msg.method === "elicitation/create" && "id" in msg) {
        prompts.push(JSON.stringify(msg.params));
        client.send({ jsonrpc: "2.0", id: msg.id, result: { action: "accept", content: { confirm: true } } }).catch(reject);
      }
      if ("result" in msg) resolve(msg.result);
      if ("error" in msg) reject(msg.error);
    };
    client.send({ jsonrpc: "2.0", id: ++id, method, params }).catch(reject);
  });
  try {
    await rpc("initialize", { protocolVersion: "2026-07-28", capabilities: { elicitation: { form: {} } }, clientInfo: { name: "test", version: "1" } });
    await client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    const params = { name: "send_bulk_privacy_requests", arguments: input };
    const result = await rpc("tools/call", params);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("privacy@a.test");
    expect(prompts[0]).toContain("privacy@b.test");
    expect(JSON.stringify(result)).toContain("box:42");
    expect(sendPrivacyRequest).toHaveBeenCalledTimes(2);
  } finally { await server.close(); }
});
