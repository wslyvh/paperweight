import type { McpServer } from "@modelcontextprotocol/server";
import Database from "better-sqlite3";
import { vi } from "vitest";
import { spamVendorMessages, trashVendorMessages } from "../../main/services/account";
import { sendEmail } from "../../main/services/email";
import { getAllUnsubscribeMethodsForVendor, markListUnsubscribed } from "../../main/services/messages";
import { hasWriteAccess } from "../runtime";
import { registerCompanyTools } from "./companies";

vi.mock("../../main/services/account", () => ({
  spamVendorMessages: vi.fn(async () => ({ success: true })),
  trashVendorMessages: vi.fn(async () => ({ success: true })),
}));
const db = new Database(":memory:");
db.exec(`CREATE TABLE vendors(id INTEGER PRIMARY KEY, root_domain TEXT UNIQUE, name TEXT);
  INSERT INTO vendors VALUES (7, 'news.test', 'News'), (8, 'other.test', 'Other'), (10, 'github.io', 'Legacy')`);
afterAll(() => db.close());
vi.mock("../../main/db", () => ({ getDb: () => db }));
vi.mock("../../main/services/vendors", () => ({}));
vi.mock("../../main/services/cases", () => ({}));
vi.mock("../../main/services/pii", () => ({}));
vi.mock("../../main/services/settings", () => ({ requirePro: vi.fn() }));
vi.mock("../../main/services/messages", () => ({ getAllUnsubscribeMethodsForVendor: vi.fn(), markListUnsubscribed: vi.fn() }));
vi.mock("../../main/services/email", () => ({ sendEmail: vi.fn(async () => ({ success: true })) }));
vi.mock("../../main/utils/log", () => ({ actionLog: { info: vi.fn(), error: vi.fn() } }));
vi.mock("../../main/credentials", () => ({ withCredentialAccount: (_: string, fn: () => unknown) => fn() }));
vi.mock("../payload", () => ({ agentToolResult: (structuredContent: object, isError = false) => ({ structuredContent, isError }) }));
vi.mock("../runtime", () => ({
  hasWriteAccess: vi.fn(async () => true), writeAccessError: () => ({ isError: true }),
  getSelectedMailbox: () => "box",
  requireSelectedMailbox: (box: string) => { if (box !== "box") throw new Error(); },
  withSelectedMailboxAction: (fn: (email: string) => unknown) => fn("me@example.test"),
}));

const registerTool = vi.fn();
registerCompanyTools({ registerTool } as unknown as McpServer, true);
const tools = registerTool.mock.calls;
function call(name: string, args = {}, inputResponses = {}, envelope = {}) {
  const [, { inputSchema }, handler] = tools.find(([tool]) => tool === name)!;
  const input = inputSchema.parse({ mailbox: "box", key: "box:news.test", ...args });
  return handler(input, { mcpReq: { inputResponses, envelope } });
}

function accept(preview: { inputRequests: object }) {
  const keys = Object.keys(preview.inputRequests);
  expect(keys).toHaveLength(1);
  return { [keys[0]]: { action: "accept", content: { confirm: true } } };
}

const methods = vi.mocked(getAllUnsubscribeMethodsForVendor);
const oneClick = { method: "rfc8058", url: "https://news.test/unsubscribe/token" } as const;
const mailto = { method: "list-unsubscribe", url: "mailto:leave@news.test?subject=Stop" } as const;
const request = vi.fn(async () => new Response(null, { status: 204 }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", request);
  methods.mockReturnValue([oneClick]);
});
afterEach(() => vi.unstubAllGlobals());

it.each(["trash_company_messages", "report_company_spam", "unsubscribe_company"])(
  "rejects %s on a shared domain before asking for approval", async name => {
    const result = await call(name, { key: "box:github.io" });
    expect(result.isError).toBe(true);
    expect(result.inputRequests).toBeUndefined();
    expect(methods).not.toHaveBeenCalled();
    expect(trashVendorMessages).not.toHaveBeenCalled();
    expect(spamVendorMessages).not.toHaveBeenCalled();
  },
);

it.each([
  ["trash_company_messages", {}, "trash", "marketing", trashVendorMessages, [7, ["promotion"]]],
  ["trash_company_messages", { scope: "all" }, "trash", "all", trashVendorMessages, [7, undefined]],
  ["report_company_spam", {}, "spam", "marketing", spamVendorMessages, [7]],
] as const)("confirms %s %j once for this mailbox, company and scope", async (name, args, action, scope, service, expected) => {
  const preview = await call(name, args);
  expect(service).not.toHaveBeenCalled();
  const prompt = JSON.stringify(preview.inputRequests).toLowerCase();
  for (const text of ["me@example.test", "news.test", action, scope]) expect(prompt).toContain(text);
  const approval = accept(preview);
  expect((await call(name, args, approval)).structuredContent.status).toBe("completed");
  expect(service).toHaveBeenCalledExactlyOnceWith(...expected);
});

it.each([[oneClick, "one-click"], [mailto, "email"]] as const)("confirms only the selected %j unsubscribe", async (target, method) => {
  methods.mockReturnValue([target]);
  const preview = await call("unsubscribe_company");
  expect(request).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
  const prompt = JSON.stringify(preview.inputRequests).toLowerCase();
  for (const text of ["me@example.test", "news.test", "unsubscribe", method]) expect(prompt).toContain(text);
  const approval = accept(preview);
  const result = await call("unsubscribe_company", {}, approval);
  expect(result.structuredContent).toMatchObject({ status: "unsubscribed", url: target.url,
    company: { name: "News", domain: "news.test", key: "box:news.test" } });
  expect(markListUnsubscribed).toHaveBeenCalledExactlyOnceWith(7, target.url);
});

const browser = { method: "list-unsubscribe", url: "https://news.test/preferences" } as const;

it("returns a pending browser page without approval, even with an email fallback", async () => {
  methods.mockReturnValue([browser, { ...mailto, method: "footer" }]);
  const result = await call("unsubscribe_company");
  expect(result.structuredContent).toMatchObject({ status: "manual_required", url: browser.url, remainingTargets: 2 });
  expect(result.content[0].text).toContain(browser.url);
  expect(sendEmail).not.toHaveBeenCalled();
  expect(markListUnsubscribed).not.toHaveBeenCalled();
});

it.each([[{ ...mailto, url: mailto.url + "Now" }], [{ ...mailto, method: "footer" }], [browser], [undefined]] as const)(
  "rejects an approved email if the selected target changes to %j", async target => {
    methods.mockReturnValue([mailto]);
    const approval = accept(await call("unsubscribe_company"));
    methods.mockReturnValue(target ? [target] : []);
    expect((await call("unsubscribe_company", {}, approval)).isError).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  },
);

it.each([
  ["report_company_spam", {}],
  ["trash_company_messages", { scope: "all" }],
  ["trash_company_messages", { key: "box:other.test" }],
  ["trash_company_messages", { mailbox: "other" }],
] as const)("consumes a trash approval even on a changed retry: %s %j", async (name, args) => {
  const approval = accept(await call("trash_company_messages"));
  expect((await call(name, args, approval)).isError).toBe(true);
  expect((await call("trash_company_messages", {}, approval)).isError).toBe(true);
  expect(trashVendorMessages).not.toHaveBeenCalled();
  expect(spamVendorMessages).not.toHaveBeenCalled();
});

it("rejects approval if the same domain now resolves to another vendor", async () => {
  const approval = accept(await call("report_company_spam"));
  db.exec("UPDATE vendors SET id = 9 WHERE id = 7");
  try {
    expect((await call("report_company_spam", {}, approval)).isError).toBe(true);
    expect(spamVendorMessages).not.toHaveBeenCalled();
  } finally { db.exec("UPDATE vendors SET id = 7 WHERE id = 9"); }
});

it("consumes approval before rechecking write access", async () => {
  const approval = accept(await call("report_company_spam"));
  vi.mocked(hasWriteAccess).mockResolvedValueOnce(false);
  expect((await call("report_company_spam", {}, approval)).isError).toBe(true);
  expect((await call("report_company_spam", {}, approval)).isError).toBe(true);
  expect(spamVendorMessages).not.toHaveBeenCalled();
});

it("does not send if the client lacks elicitation or the user declines", async () => {
  const name = "unsubscribe_company";
  const unavailable = await call(name, {}, {}, { clientCapabilities: {} });
  expect(unavailable).toMatchObject({ isError: true, structuredContent: { status: "unavailable" } });
  const [key] = Object.keys((await call(name)).inputRequests);
  expect((await call(name, {}, { [key]: { action: "decline" } })).isError).toBe(true);
  expect(request).not.toHaveBeenCalled();
});
