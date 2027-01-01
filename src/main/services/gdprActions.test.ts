import { vi } from "vitest";
vi.mock("./cases", () => ({
  createGdprCase: vi.fn(),
  getGdprCaseById: vi.fn(),
  insertGdprCaseEvent: vi.fn(),
  queryGdprCases: vi.fn(() => []),
}));
vi.mock("./email", () => ({ sendEmail: vi.fn() }));
vi.mock("./settings", () => ({ requirePro: vi.fn(), getSetting: vi.fn(() => "Test User") }));
vi.mock("./vendors", () => ({
  getRequestContact: vi.fn(),
  getCompanyRelationship: () => ({ references: [] }),
  updateVendor: vi.fn(),
}));

import {
  createGdprCase,
  getGdprCaseById,
  insertGdprCaseEvent,
  queryGdprCases,
} from "./cases";
import { sendEmail } from "./email";
import { sendCaseMessage, sendPrivacyRequest } from "./gdprActions";
import { getRequestContact, updateVendor } from "./vendors";

const getDetail = vi.mocked(getRequestContact);
const update = vi.mocked(updateVendor);
const send = vi.mocked(sendEmail);
const createCase = vi.mocked(createGdprCase);
const getCase = vi.mocked(getGdprCaseById);
const addEvent = vi.mocked(insertGdprCaseEvent);
const queryCases = vi.mocked(queryGdprCases);
const approve = vi.fn(async () => "confirmed" as const);

beforeEach(() => {
  vi.clearAllMocks();
  queryCases.mockReturnValue([]);
});

describe("sendPrivacyRequest", () => {
  it("uses the App recipient and requester defaults, sends, then opens a case", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, root_domain: "example.nl" },
      company: { email: "privacy@example.nl" },
      senders: [],
      receivedAddresses: [{ address: "alias@example.test" }],
    } as never);
    send.mockResolvedValue({ success: true, messageId: "sent-id" });
    createCase.mockReturnValue({ id: 12 } as never);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.nl", requestType: "access" },
      "mailbox@example.test", approve,
    )).resolves.toEqual({ status: "sent", caseId: 12, messageId: "sent-id" });

    expect(update).toHaveBeenCalledWith(7, { account_email: "alias@example.test" });
    expect(approve).toHaveBeenCalledWith({
      message: expect.objectContaining({ subject: expect.any(String), body: expect.any(String) }),
      companyName: "example.nl",
      recipient: "privacy@example.nl",
      action: "access",
    });
    expect(send).toHaveBeenCalledWith(
      "privacy@example.nl",
      expect.any(String),
      expect.stringContaining("alias@example.test"),
    );
    expect(createCase).toHaveBeenCalledWith(expect.objectContaining({
      vendorId: 7,
      requestType: "access",
      recipientEmail: "privacy@example.nl",
      sentMessageId: "sent-id",
    }));
  });

  it("returns sent_case_failed with the message id and records without sending again", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, root_domain: "example.nl" },
      company: { email: "privacy@example.nl" },
      senders: [],
      receivedAddresses: [],
    } as never);
    send.mockResolvedValue({ success: true, messageId: "sent-id" });
    createCase.mockImplementationOnce(() => { throw new Error("disk full"); });
    createCase.mockReturnValue({ id: 12 } as never);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.nl", requestType: "access" },
      "mailbox@example.test", approve,
    )).resolves.toEqual({ status: "sent_case_failed", messageId: "sent-id" });
    expect(send).toHaveBeenCalledTimes(1);

    const original = createCase.mock.calls[0][0];
    getDetail.mockReturnValue({
      vendor: { id: 7, root_domain: "example.nl", account_email: "new@example.test" },
      company: { email: "new@example.nl" }, senders: [], receivedAddresses: [],
    } as never);
    const retry = { vendorId: 7, companyKey: "example.nl", requestType: "access", sentMessageId: "sent-id" } as const;
    await expect(sendPrivacyRequest(retry, "other@example.test")).resolves.toMatchObject({ status: "failed" });
    expect(createCase).toHaveBeenCalledTimes(1);
    await expect(sendPrivacyRequest(
      retry,
      "mailbox@example.test", approve,
    )).resolves.toEqual({ status: "sent", caseId: 12, messageId: "sent-id" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledTimes(1);
    expect(createCase.mock.calls[1][0]).toEqual(original);
    await expect(sendPrivacyRequest(retry, "mailbox@example.test")).resolves.toMatchObject({ status: "failed" });
  });

  it("distinguishes two failed inserts without provider IDs and never guesses or resends", async () => {
    getDetail.mockReturnValue({ vendor: { id: 7, root_domain: "example.nl" }, senders: [], receivedAddresses: [] } as never);
    send.mockResolvedValue({ success: true });
    const fail = () => { throw new Error("disk full"); };
    createCase.mockImplementationOnce(fail).mockImplementationOnce(fail).mockReturnValue({ id: 12 } as never);
    const req = { vendorId: 7, companyKey: "example.nl", requestType: "access" } as const;
    const mailbox = "me@example.test";
    const first = await sendPrivacyRequest({ ...req, recipient: "first@example.nl" }, mailbox, approve);
    const second = await sendPrivacyRequest({ ...req, recipient: "second@example.nl" }, mailbox, approve);
    expect((await sendPrivacyRequest({ ...req, recordOnly: true }, mailbox)).status).toBe("failed");
    expect(second.recoveryId).not.toBe(first.recoveryId);
    const retry = { ...req, recordOnly: true, sentMessageId: second.recoveryId };
    expect((await sendPrivacyRequest(retry, mailbox)).status).toBe("sent");
    expect(createCase.mock.calls[2][0]).toEqual(createCase.mock.calls[1][0]);
    expect(createCase.mock.calls[2][0].sentMessageId).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("rejects a retry with no stored send even when all request fields are present", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, account_email: "new@example.test" },
      company: { email: "other@example.test" }, senders: [], receivedAddresses: [],
    } as never);
    const request = {
      vendorId: 7, companyKey: "example.test", requestType: "access", recordOnly: true,
      requester: "alias@example.test", recipient: "privacy@example.test", userName: "Original",
      reference: "C123", phoneSuffix: "482", language: "en",
    } as const;
    expect((await sendPrivacyRequest(request, "mailbox@example.test")).status).toBe("failed");
    expect(createCase).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not send when only a no-reply address is available", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, root_domain: "example.test" },
      senders: [{ sender_email: "no-reply@example.test" }],
      receivedAddresses: [],
    } as never);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.test", requestType: "deletion" },
      "mailbox@example.test",
    )).resolves.toEqual({ status: "no_recipient" });
    expect(send).not.toHaveBeenCalled();
  });

  it("uses an explicit request language instead of the domain default", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, root_domain: "example.nl" },
      company: { email: "privacy@example.nl" },
      senders: [],
      receivedAddresses: [],
    } as never);
    send.mockResolvedValue({ success: true });
    createCase.mockReturnValue({ id: 12 } as never);

    await sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.nl", requestType: "access", language: "de" },
      "mailbox@example.test", approve,
    );

    expect(send).toHaveBeenCalledWith(
      "privacy@example.nl",
      "Antrag auf Auskunft über personenbezogene Daten",
      expect.any(String),
    );
  });

  it("refuses a duplicate active case before requesting approval or sending", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, name: "Example", root_domain: "example.test" },
      company: { email: "privacy@example.test" },
      senders: [],
      receivedAddresses: [],
    } as never);
    queryCases.mockReturnValue([{ requestType: "access" }] as never);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.test", requestType: "access" },
      "mailbox@example.test", approve,
    )).resolves.toEqual({ status: "active_case_exists" });
    expect(approve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not send without an approval callback", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, name: "Example", root_domain: "example.test" },
      company: { email: "privacy@example.test" },
      senders: [],
      receivedAddresses: [],
    } as never);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.test", requestType: "access" },
      "mailbox@example.test",
    )).resolves.toEqual({ status: "approval_unavailable" });
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the recipient override for approval and does not send when declined", async () => {
    getDetail.mockReturnValue({
      vendor: { id: 7, name: "Example", root_domain: "example.test" },
      company: { email: "privacy@example.test" },
      senders: [],
      receivedAddresses: [],
    } as never);
    const decline = vi.fn(async () => "declined" as const);

    await expect(sendPrivacyRequest(
      { vendorId: 7, companyKey: "example.test", requestType: "deletion", recipient: "legal@other-domain.test" },
      "mailbox@example.test", decline,
    )).resolves.toEqual({ status: "declined" });
    expect(decline).toHaveBeenCalledWith({
      message: expect.objectContaining({ subject: expect.any(String), body: expect.any(String) }),
      companyName: "Example",
      recipient: "legal@other-domain.test",
      action: "deletion",
    });
    expect(update).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("sendCaseMessage", () => {
  it.each(["reminder", "followup"] as const)("blocks a mismatched %s before approval", async action => {
    getCase.mockReturnValue({ id: 4, vendorId: 7, status: "active", nextAction: action,
      recipientEmail: "privacy@notexample.test", vendorDomain: "example.test", events: [],
      requestType: "deletion", openedAt: Date.now() } as never);
    getDetail.mockReturnValue({ vendor: { id: 7, root_domain: "example.test" }, senders: [] } as never);
    await expect(sendCaseMessage(4, action, "me@example.test", approve))
      .resolves.toEqual({ status: "recipient_mismatch" });
    expect(approve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(addEvent).not.toHaveBeenCalled();
  });

  it("only sends the action currently due and records it after success", async () => {
    getCase.mockReturnValue({
      id: 4,
      status: "active",
      nextAction: "reminder",
      recipientEmail: "privacy@example.test",
      requestType: "deletion",
      openedAt: 1_700_000_000_000,
      accountEmail: "account@example.test",
      vendorName: "Example",
      vendorDomain: "example.test",
      sentMessageId: "original-id",
      events: [{ actionType: "gdpr_request_sent", subject: "Delete my data" }],
    } as never);
    send.mockResolvedValue({ success: true });

    await expect(sendCaseMessage(4, "reminder", "mailbox@example.test", approve))
      .resolves.toEqual({ status: "sent" });
    expect(send).toHaveBeenCalledWith(
      "privacy@example.test",
      "Re: Delete my data",
      expect.stringContaining("Test User"),
      "original-id",
    );
    expect(approve).toHaveBeenCalledWith({
      message: expect.objectContaining({ subject: expect.any(String), body: expect.any(String) }),
      companyName: "Example",
      recipient: "privacy@example.test",
      action: "reminder",
      inReplyTo: "original-id",
    });
    expect(addEvent).toHaveBeenCalledWith(
      4,
      "reminder_sent",
      expect.objectContaining({ subject: "Re: Delete my data" }),
    );
  });

  it("does not send an action that is not due", async () => {
    getCase.mockReturnValue({
      id: 4,
      status: "active",
      nextAction: "reminder",
      recipientEmail: "privacy@example.test",
    } as never);

    await expect(sendCaseMessage(4, "followup", "mailbox@example.test"))
      .resolves.toEqual({ status: "not_available" });
    expect(send).not.toHaveBeenCalled();
  });

  it("returns sent_event_failed with the message id and records without sending again", async () => {
    getCase.mockReturnValue({
      id: 4,
      status: "active",
      nextAction: "reminder",
      recipientEmail: "privacy@example.test",
      requestType: "deletion",
      openedAt: 1_700_000_000_000,
      accountEmail: "account@example.test",
      vendorName: "Example",
      vendorDomain: "example.test",
      sentMessageId: "original-id",
      events: [{ actionType: "gdpr_request_sent", subject: "Delete my data" }],
    } as never);
    send.mockResolvedValue({ success: true, messageId: "follow-id" });
    addEvent.mockImplementationOnce(() => { throw new Error("disk full"); });

    await expect(sendCaseMessage(4, "reminder", "mailbox@example.test", approve))
      .resolves.toEqual({ status: "sent_event_failed", messageId: "follow-id" });
    expect(send).toHaveBeenCalledTimes(1);

    const { getSetting } = await import("./settings");
    vi.mocked(getSetting).mockReturnValue("Changed after send");
    await expect(sendCaseMessage(
      4,
      "reminder",
      "mailbox@example.test",
      approve,
      true,
      "follow-id",
    )).resolves.toEqual({ status: "sent", messageId: "follow-id" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledTimes(1);
    expect(addEvent.mock.calls[1]).toEqual(addEvent.mock.calls[0]);
  });
});


it("blocks Free privacy requests before approval, sending, or local changes", async () => {
  const { requirePro } = await import("./settings");
  vi.mocked(requirePro).mockImplementationOnce(() => { throw new Error("Pro required"); });
  await expect(sendPrivacyRequest(
    { vendorId: 7, companyKey: "example.nl", requestType: "access" },
    "mailbox@example.test", approve,
  )).rejects.toThrow("Pro required");
  expect(approve).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(createCase).not.toHaveBeenCalled();
});
