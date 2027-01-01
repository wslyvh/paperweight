import type { McpServer } from "@modelcontextprotocol/server";
import Database from "better-sqlite3";
import { vi } from "vitest";
import { hasWriteAccess } from "../runtime";
import { registerBulkMail } from "./bulkMail";

const db = new Database(":memory:");
db.exec(`CREATE TABLE vendors(id INTEGER PRIMARY KEY, root_domain TEXT UNIQUE);
  INSERT INTO vendors VALUES (1, 'a.test'), (2, 'b.test'), (3, 'co.id')`);
afterAll(() => db.close());

vi.mock("../../main/db", () => ({ getDb: () => db }));
const runBulkMail = vi.hoisted(() => vi.fn(async () => [{ id: 1, status: "failed" }, { id: 2, status: "completed" }]));
vi.mock("../../main/services/account", () => ({}));
const automaticTarget = vi.hoisted(() => vi.fn(() => ({ method: "footer", url: "mailto:unsubscribe@example.test" })));
vi.mock("../../main/services/unsubscribe", () => ({ automaticTarget }));
vi.mock("../../main/services/bulkMail", async importOriginal => ({
  ...await importOriginal<typeof import("../../main/services/bulkMail")>(), runBulkMail,
}));
vi.mock("../../main/credentials", () => ({ withCredentialAccount: (_: string, fn: () => unknown) => fn() }));
vi.mock("../payload", () => ({ agentToolResult: (structuredContent: object, isError = false) => ({
  structuredContent, isError, content: [{ type: "text", text: JSON.stringify(structuredContent) }],
}) }));
vi.mock("../runtime", () => ({
  hasWriteAccess: vi.fn(async () => true), writeAccessError: () => ({ isError: true }),
  getSelectedMailbox: () => "box",
  requireSelectedMailbox: (box: string) => { if (box !== "box") throw new Error(); },
  withSelectedMailboxAction: (fn: (email: string) => unknown) => fn("me@example.test"),
}));

beforeEach(() => vi.clearAllMocks());
const registerTool = vi.fn();
registerBulkMail({ registerTool } as unknown as McpServer);
const [, { inputSchema }, handler] = registerTool.mock.calls[0];
const input = { mailbox: "box", keys: ["box:b.test", "box:a.test"], action: "unsubscribe" };
const call = (args = {}, inputResponses = {}) => handler(inputSchema.parse({ ...input, ...args }), { mcpReq: { inputResponses } });

function accept(preview: { inputRequests: object }, confirm = true) {
  const [key] = Object.keys(preview.inputRequests);
  return { [key]: { action: "accept", content: { confirm } } };
}

it("rejects a changed unsubscribe destination before executing any approved actions", async () => {
  const approval = accept(await call());
  automaticTarget.mockReturnValueOnce({ method: "footer", url: "mailto:other@example.test" });
  expect((await call({}, approval)).isError).toBe(true);
  expect(runBulkMail).not.toHaveBeenCalled();
});

it("previews the mailbox and every company before running the approved batch once", async () => {
  const preview = await call();
  const prompt = JSON.stringify(preview.inputRequests);
  for (const text of ["me@example.test", "unsubscribe", "b.test", "a.test"]) expect(prompt.toLowerCase()).toContain(text);
  expect(runBulkMail).not.toHaveBeenCalled();
  const approval = accept(preview);
  const result = await call({}, approval);
  expect(result.structuredContent.items).toEqual([
    { key: "box:a.test", status: "failed" }, { key: "box:b.test", status: "completed" },
  ]);
  expect((await call({}, approval)).isError).toBe(true);
  expect(runBulkMail).toHaveBeenCalledExactlyOnceWith([2, 1], "unsubscribe", false, expect.any(Function), undefined, expect.any(Array));
});

it.each([
  { keys: ["box:a.test", "box:b.test"] }, { action: "spam" }, { trashAlso: true },
  { mailbox: "other", keys: ["other:b.test", "other:a.test"] },
])("invalidates an approval when the batch changes: %j", async change => {
  const approval = accept(await call());
  expect((await call(change, approval)).isError).toBe(true);
  expect((await call({}, approval)).isError).toBe(true);
  expect(runBulkMail).not.toHaveBeenCalled();
});

it("rejects expired or declined approval", async () => {
  const preview = await call();
  expect((await call({}, accept(preview, false))).isError).toBe(true);
  await call({}, accept(preview));
  const stale = accept(await call());
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 300_001);
  try { expect((await call({}, stale)).isError).toBe(true); }
  finally { vi.restoreAllMocks(); }
  expect(runBulkMail).not.toHaveBeenCalled();
});

it.each(["box:missing.test", "other:a.test", "box:co.id"])("rejects an unavailable company before approval: %s", async key => {
  expect((await call({ keys: [key] })).isError).toBe(true);
  expect(runBulkMail).not.toHaveBeenCalled();
});

it.each([
  ["unsubscribe", true, "also trash"], ["spam", false, "spam"], ["trash", false, "trash"],
] as const)("shows the marketing-only scope for %s", async (action, trashAlso, effect) => {
  const args = { action, trashAlso };
  const preview = await call(args);
  const prompt = JSON.stringify(preview.inputRequests).toLowerCase();
  expect(prompt).toContain(effect);
  expect(prompt).toContain("marketing");
  expect(runBulkMail).not.toHaveBeenCalled();
});

it("rechecks write access after the prompt and consumes the denied approval", async () => {
  const approval = accept(await call());
  vi.mocked(hasWriteAccess).mockResolvedValueOnce(false);
  expect((await call({}, approval)).isError).toBe(true);
  await call({}, approval);
  expect(runBulkMail).not.toHaveBeenCalled();
});
