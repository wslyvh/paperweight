import { vi } from "vitest";

const mocks = vi.hoisted(() => {
  vi.stubGlobal("__GOOGLE_CLIENT_ID__", "fixture-google");
  vi.stubGlobal("__GOOGLE_CLIENT_SECRET__", "fixture-secret");
  vi.stubGlobal("__MICROSOFT_CLIENT_ID__", "fixture-microsoft");
  return {
    loadCredentials: vi.fn(),
    listMailboxes: vi.fn(),
  };
});

vi.mock("../credentials", () => ({
  loadCredentials: mocks.loadCredentials,
  saveCredentials: vi.fn(),
}));
vi.mock("../services/settings", () => ({ getSetting: () => undefined }));
vi.mock("../utils/log", () => ({
  authLog: { error: vi.fn(), info: vi.fn() },
  syncLog: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("imapflow", () => ({
  ImapFlow: class {
    mailbox: unknown;
    on() {}
    removeListener() {}
    async connect() {}
    async logout() {}
    async list() {
      return mocks.listMailboxes();
    }
    async getMailboxLock() {
      return { release() {} };
    }
    async *fetch() {}
  },
}));
vi.mock("@paperweight/analysis", async () => ({
  ...await import("../../../analysis/src/delivery-status"),
  analyzeMessage: vi.fn(),
}));

import { createGmailProvider } from "./gmail";
import { createImapProvider } from "./imap";
import { createMicrosoftProvider } from "./microsoft";

const gmailCredentials = {
  providerType: "gmail",
  gmail: { accessToken: "fixture-token", refreshToken: "", expiresAt: Date.now() + 600_000 },
};
const microsoftCredentials = {
  providerType: "microsoft",
  microsoft: { accessToken: "fixture-token", refreshToken: "", expiresAt: Date.now() + 600_000 },
};
const imapCredentials = {
  providerType: "imap",
  imap: {
    host: "imap.example.test",
    port: 993,
    tls: true,
    username: "user@example.test",
    password: "fixture-password",
  },
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(mocks.loadCredentials).mockResolvedValue(gmailCredentials);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Gmail folder selection", () => {
  it("lists selectable system labels and user labels with existing defaults", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      labels: [
        { id: "INBOX", name: "INBOX", type: "system" },
        { id: "SPAM", name: "SPAM", type: "system" },
        { id: "IMPORTANT", name: "IMPORTANT", type: "system" },
        { id: "CATEGORY_PERSONAL", name: "CATEGORY_PERSONAL", type: "system" },
        { id: "Custom", name: "Custom", type: "user" },
      ],
    })));

    await expect(createGmailProvider().listFolders()).resolves.toEqual([
      { id: "Custom", name: "Custom", defaultSelected: true },
      { id: "IMPORTANT", name: "Important", defaultSelected: true },
      { id: "INBOX", name: "Inbox", defaultSelected: true },
      { id: "CATEGORY_PERSONAL", name: "Primary", defaultSelected: true },
      { id: "SPAM", name: "Spam", defaultSelected: false },
    ]);
  });

  it("preserves folder and page position in its pagination cursor", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ messages: [], nextPageToken: "inbox-page-2" }))
      .mockResolvedValueOnce(jsonResponse({ messages: [] }))
      .mockResolvedValueOnce(jsonResponse({ messages: [] })));
    const provider = createGmailProvider(undefined, ["INBOX", "Label_custom"]);

    const first = await provider.listMessages(new Date(0));
    expect(first.nextPageToken).toBe(JSON.stringify({
      folderIndex: 0,
      pageToken: "inbox-page-2",
    }));

    const second = await provider.listMessages(new Date(0), undefined, first.nextPageToken);
    expect(second.nextPageToken).toBeUndefined();

    const requestedLabels = vi.mocked(fetch).mock.calls.map(([url]) =>
      new URL(String(url)).searchParams.get("labelIds"),
    );
    expect(requestedLabels).toEqual(["INBOX", "INBOX", "Label_custom"]);
    expect(new URL(String(vi.mocked(fetch).mock.calls[1][0])).searchParams.get("pageToken"))
      .toBe("inbox-page-2");
  });
});

describe("Microsoft folder selection", () => {
  it("lists nested folders and marks excluded system folders unselected", async () => {
    vi.mocked(mocks.loadCredentials).mockResolvedValue(microsoftCredentials);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/childFolders")) {
        return jsonResponse({
          value: [{ id: "child", displayName: "Nested", childFolderCount: 0 }],
        });
      }
      return jsonResponse({
        value: [
          { id: "inbox", displayName: "Inbox", childFolderCount: 1 },
          { id: "junk", displayName: "Junk", wellKnownName: "junkemail", childFolderCount: 0 },
        ],
      });
    }));

    const folders = await createMicrosoftProvider().listFolders();
    expect(folders).toEqual([
      { id: "inbox", name: "Inbox", defaultSelected: true },
      { id: "junk", name: "Junk", defaultSelected: false },
      { id: "child", name: "Nested", defaultSelected: true },
    ]);
  });

  it("does not fetch messages outside the selected folders and preserves Graph pagination", async () => {
    vi.mocked(mocks.loadCredentials).mockResolvedValue(microsoftCredentials);
    const nextLink = "https://graph.microsoft.com/v1.0/me/messages?$skiptoken=next";
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      value: [{ id: "not-selected", parentFolderId: "folder-b" }],
      "@odata.nextLink": nextLink,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createMicrosoftProvider(undefined, ["folder-a"])
      .listMessages(new Date(0));

    expect(result).toEqual({ messages: [], nextPageToken: nextLink });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/me/messages?");
  });
});

describe("IMAP folder selection", () => {
  it("lists available mailboxes and preserves the all-mail default", async () => {
    vi.mocked(mocks.loadCredentials).mockResolvedValue(imapCredentials);
    vi.mocked(mocks.listMailboxes).mockResolvedValue([
      { path: "INBOX" },
      { path: "All Mail", specialUse: "\\All" },
      { path: "" },
    ]);
    const provider = createImapProvider();
    await provider.connect();

    await expect(provider.listFolders()).resolves.toEqual([
      { id: "All Mail", name: "All Mail", defaultSelected: true },
      { id: "INBOX", name: "INBOX", defaultSelected: false },
    ]);
    await provider.disconnect();
  });

  it("rejects multiple selected mailboxes", async () => {
    vi.mocked(mocks.loadCredentials).mockResolvedValue(imapCredentials);
    vi.mocked(mocks.listMailboxes).mockResolvedValue([{ path: "INBOX" }]);
    const provider = createImapProvider(undefined, ["INBOX", "Archive"]);
    await provider.connect();

    await expect(provider.listMessages(new Date(0)))
      .rejects.toThrow("IMAP supports selecting one folder at a time");
    await provider.disconnect();
  });
});
