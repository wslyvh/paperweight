import Database from "better-sqlite3";
import { vi } from "vitest";
import { spamVendorMessages, trashVendorMessages } from "./account";
import { automaticTarget, unsubscribeVendor } from "./unsubscribe";
import { prepareBulkMail, runBulkMail } from "./bulkMail";

const db = new Database(":memory:");
db.exec("CREATE TABLE vendors(id INTEGER PRIMARY KEY, root_domain TEXT)");
for (let id = 1; id <= 51; id++) db.prepare("INSERT INTO vendors VALUES (?, ?)").run(id, `shop${id}.test`);
db.exec("INSERT INTO vendors VALUES (52, 'co.id')");
afterAll(() => db.close());
vi.mock("../db", () => ({ getDb: () => db }));
vi.mock("./account", () => ({ spamVendorMessages: vi.fn(), trashVendorMessages: vi.fn() }));
vi.mock("./unsubscribe", () => ({ automaticTarget: vi.fn(), unsubscribeVendor: vi.fn() }));

beforeEach(() => { vi.resetAllMocks(); });

const target = { method: "rfc8058", url: "https://example.test/leave" } as const;

it("never picks a destination at execution when the automatic snapshot is missing or malformed", async () => {
  for (const targets of [undefined, [], ["automatic"], [{ method: "footer", url: "https://example.test" }]]) {
    await expect(runBulkMail([1], "unsubscribe", true, () => {}, undefined, targets)).rejects.toThrow();
  }
  expect(unsubscribeVendor).not.toHaveBeenCalled();
  expect(trashVendorMessages).not.toHaveBeenCalled();
});

it("checks the entire selection after the initial mailbox guard resolves", async () => {
  const check = async () => { db.exec("DELETE FROM vendors WHERE id = 2"); };
  try {
    await expect(runBulkMail([1, 2], "spam", false, check)).rejects.toThrow();
    expect(spamVendorMessages).not.toHaveBeenCalled();
  } finally { db.exec("INSERT INTO vendors VALUES (2, 'shop2.test')"); }
});

it.each(["trash", "spam", "unsubscribe"] as const)("rejects an entire %s batch with a legacy suffix group", async action => {
  const ids = [1, 52];
  expect(prepareBulkMail(ids, action, false)).toHaveProperty("error");
  await expect(runBulkMail(ids, action, false, () => {}, undefined, [target, target])).rejects.toThrow();
  expect(automaticTarget).not.toHaveBeenCalled();
  expect(unsubscribeVendor).not.toHaveBeenCalled();
  expect(trashVendorMessages).not.toHaveBeenCalled();
  expect(spamVendorMessages).not.toHaveBeenCalled();
});

it("accepts up to 50 distinct current vendors and rejects malformed batches without effects", async () => {
  const ids = Array.from({ length: 50 }, (_, i) => i + 1);
  for (const [selection, action, trashAlso] of [
    [[1, 999], "trash", false], [[], "trash", false], [[...ids, 51], "spam", false], [[1, 1], "unsubscribe", false],
    [["1"], "spam", false], [[1], "other", false], [[1], "trash", true], [[1], "unsubscribe", 1],
  ] as const) {
    await expect(runBulkMail(selection, action, trashAlso, () => {})).rejects.toThrow();
  }
  expect(unsubscribeVendor).not.toHaveBeenCalled();
  expect(trashVendorMessages).not.toHaveBeenCalled();
  expect(spamVendorMessages).not.toHaveBeenCalled();
  await expect(runBulkMail(ids, "spam", false, () => {})).resolves.toHaveLength(50);
});

it("only trashes promotions after automatic unsubscribe succeeds and reports partial failures", async () => {
  vi.mocked(unsubscribeVendor)
    .mockResolvedValueOnce({ status: "manual_required", method: "browser", url: "https://example.test/" })
    .mockResolvedValueOnce({ status: "failed" })
    .mockResolvedValue({ status: "unsubscribed", method: "one_click", remainingTargets: 1 });
  vi.mocked(trashVendorMessages).mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true });

  await expect(runBulkMail([1, 2, 3, 4], "unsubscribe", true, () => {}, undefined, [target, target, target, target])).resolves.toEqual([
    { id: 1, status: "manual_required" },
    { id: 2, status: "failed" },
    { id: 3, status: "unsubscribed_trash_failed" },
    { id: 4, status: "completed" },
  ]);
  expect(unsubscribeVendor).toHaveBeenCalledWith(1, target);
  expect(vi.mocked(trashVendorMessages).mock.calls).toEqual([[3, ["promotion"]], [4, ["promotion"]]]);
});

it.each(["spam", "trash"] as const)("keeps progress and individual %s results after provider errors", async action => {
  const move = action === "spam" ? spamVendorMessages : trashVendorMessages;
  vi.mocked(move).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
  const progress = vi.fn();
  await expect(runBulkMail([7, 5, 6], action, false, () => {}, progress)).resolves.toEqual([
    { id: 7, status: "failed" }, { id: 5, status: "failed" }, { id: 6, status: "completed" },
  ]);
  expect(progress.mock.calls).toEqual([[1], [2], [3]]);
  if (action === "trash") expect(move).toHaveBeenCalledWith(6, ["promotion"]);
  else expect(trashVendorMessages).not.toHaveBeenCalled();
});

it("stops before follow-up trash and all subsequent actions if the mailbox changes", async () => {
  vi.mocked(unsubscribeVendor).mockResolvedValue({ status: "unsubscribed" });
  const check = vi.fn().mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error("changed"); });
  await expect(runBulkMail([1, 2], "unsubscribe", true, check, undefined, [target, target])).resolves.toEqual([
    { id: 1, status: "unsubscribed_trash_failed" }, { id: 2, status: "mailbox_changed" },
  ]);
  expect(unsubscribeVendor).toHaveBeenCalledTimes(1);
  expect(trashVendorMessages).not.toHaveBeenCalled();
});

it("paces once across skipped rows and uses only the destinations prepared before confirmation", async () => {
  vi.useFakeTimers();
  try {
    const email = { method: "footer", url: "mailto:leave@example.test" } as const;
    vi.mocked(automaticTarget).mockReturnValueOnce(email).mockReturnValueOnce(undefined).mockReturnValueOnce(target);
    const batch = prepareBulkMail([1, 2, 3], "unsubscribe", false);
    if (!batch.ids) throw new Error(batch.error);
    vi.mocked(automaticTarget).mockReturnValue(email);
    vi.mocked(unsubscribeVendor).mockResolvedValueOnce({ status: "failed", method: "email" })
      .mockResolvedValueOnce({ status: "not_available" });
    const start = Date.now();
    const pending = runBulkMail(batch.ids, batch.action, false, () => {}, undefined, batch.targets);
    await vi.runAllTimersAsync();
    expect((await pending).map(row => row.status)).toEqual(["failed", "not_available", "not_available"]);
    expect(vi.mocked(unsubscribeVendor).mock.calls).toEqual([[1, email], [3, target]]);
    expect(Date.now() - start).toBe(300);
  } finally { vi.useRealTimers(); }
});

it("paces even failed email attempts and rechecks the mailbox before the next vendor", async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(unsubscribeVendor).mockResolvedValueOnce({ status: "failed", method: "email" })
      .mockResolvedValue({ status: "unsubscribed", method: "one_click" });
    let active = true;
    const pending = runBulkMail([1, 2, 3], "unsubscribe", false, () => {
      if (!active) throw new Error("changed");
    }, undefined, [target, target, target]);
    await vi.advanceTimersByTimeAsync(299);
    active = false;
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual([
      { id: 1, status: "failed" }, { id: 2, status: "mailbox_changed" }, { id: 3, status: "mailbox_changed" },
    ]);
    expect(unsubscribeVendor).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});