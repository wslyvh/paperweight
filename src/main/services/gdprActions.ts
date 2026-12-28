import { detectLanguageFromDomain } from "@shared/gdpr/resolution";
import {
  relationshipFields,
  requestContactDefaults,
  validAddress,
  validRecipient,
} from "@shared/gdpr/contact";
import {
  buildRequestEmail,
  buildFollowupEmail,
  buildReminderEmail,
} from "@shared/gdpr/templates";
import type {
  CaseMessageResult,
  PrivacyRequest,
  PrivacyRequestResult,
  GdprRequestType,
  RequestDefaults,
} from "@shared/types";
import {
  createGdprCase,
  getGdprCaseById,
  insertGdprCaseEvent,
  queryGdprCases,
} from "./cases";
import { sendEmail } from "./email";
import { getSetting, requirePro } from "./settings";
import { getCompanyRelationship, getRequestContact, updateVendor } from "./vendors";

type OutboundEmailApprovalResult =
  | "confirmed"
  | "declined"
  | "cancelled"
  | "unavailable";

interface OutboundEmailApprovalRequest {
  companyName: string;
  recipient: string;
  action: "access" | "deletion" | "reminder" | "followup";
}

export type RequestOutboundEmailApproval = (
  request: OutboundEmailApprovalRequest,
) => Promise<OutboundEmailApprovalResult>;

function approvalStatus(
  result: Exclude<OutboundEmailApprovalResult, "confirmed">,
): "declined" | "cancelled" | "approval_unavailable" {
  if (result === "cancelled") return "cancelled";
  if (result === "unavailable") return "approval_unavailable";
  return "declined";
}

function requestContext(vendorId: number, companyKey: string, requestType: GdprRequestType, mailbox: string) {
  const detail = getRequestContact(companyKey);
  if (detail.vendor.id !== vendorId) throw new Error("Company changed while preparing request");
  const active = queryGdprCases({ status: "active", vendorId })
    .some((item) => item.requestType === requestType);
  return { vendor: detail.vendor, active, defaults: requestContactDefaults(detail, mailbox) };
}

export function requestDefaults(
  vendorId: number, companyKey: string, requestType: GdprRequestType, mailbox: string,
): RequestDefaults {
  const { active, defaults } = requestContext(vendorId, companyKey, requestType, mailbox);
  return {
    active,
    request: {
      vendorId, companyKey, requestType, ...defaults,
      userName: getSetting("userName") ?? "",
      ...relationshipFields(getCompanyRelationship(vendorId), defaults.requester),
    },
  };
}

type RequestOptions = Pick<PrivacyRequest, "vendorId" | "companyKey" | "requestType">
  & Partial<PrivacyRequest> & { recordOnly?: boolean; sentMessageId?: string };

export async function sendPrivacyRequest(
  options: RequestOptions,
  mailboxEmail: string,
  requestApproval?: RequestOutboundEmailApproval,
): Promise<PrivacyRequestResult> {
  await requirePro();
  const { vendorId, companyKey, requestType, recordOnly, sentMessageId } = options;
  const { vendor, active, defaults } = requestContext(vendorId, companyKey, requestType, mailboxEmail);
  if (active) return { status: "active_case_exists" };
  const recipient = options.recipient ?? defaults.recipient;
  if (!validRecipient(recipient)) return { status: "no_recipient" };
  const requester = options.requester ?? defaults.requester;
  if (!validAddress(requester) || (!recordOnly && requester !== defaults.requester)) return { status: "failed" };
  const message = buildRequestEmail({
    ...options, requester, recipient,
    language: options.language ?? defaults.language,
    userName: options.userName ?? getSetting("userName") ?? "",
  });

  let messageId = sentMessageId;
  if (!recordOnly && !messageId) {
    if (!requestApproval) return { status: "approval_unavailable" };
    const approval = await requestApproval({
      companyName: vendor.name || vendor.root_domain || companyKey,
      recipient,
      action: requestType,
    });
    if (approval !== "confirmed") return { status: approvalStatus(approval) };

    if (vendor.account_email !== requester) {
      updateVendor(vendorId, { account_email: requester });
    }
    const sent = await sendEmail(recipient, message.subject, message.body);
    if (!sent.success) return { status: "failed", mailboxUnavailable: sent.mailboxUnavailable };
    messageId = sent.messageId;
  } else if (!options.requester && vendor.account_email !== requester) {
    updateVendor(vendorId, { account_email: requester });
  }

  try {
    const created = createGdprCase({
      vendorId,
      requestType,
      accountEmail: requester,
      recipientEmail: recipient,
      sentMessageId: messageId,
      subject: message.subject,
      body: message.body,
    });
    return { status: "sent", caseId: created.id, messageId };
  } catch {
    return { status: "sent_case_failed", messageId };
  }
}

export async function sendCaseMessage(
  caseId: number,
  action: "reminder" | "followup",
  mailboxEmail: string,
  requestApproval?: RequestOutboundEmailApproval,
  recordOnly?: boolean,
  sentMessageId?: string,
): Promise<CaseMessageResult> {
  await requirePro();
  const detail = getGdprCaseById(caseId);
  if (
    !detail
    || detail.status !== "active"
    || detail.nextAction !== action
    || !detail.recipientEmail
  ) {
    return { status: "not_available" };
  }

  const original = [...detail.events]
    .reverse()
    .find((event) => event.actionType === "gdpr_request_sent");
  const language = detectLanguageFromDomain(detail.vendorDomain);
  const userName = getSetting("userName") || undefined;
  const build = action === "reminder" ? buildReminderEmail : buildFollowupEmail;
  const message = build(
    original?.subject,
    detail.requestType,
    detail.openedAt,
    detail.accountEmail || mailboxEmail,
    language,
    userName,
  );

  let messageId = sentMessageId;
  if (!recordOnly && !messageId) {
    if (!requestApproval) return { status: "approval_unavailable" };
    const approval = await requestApproval({
      companyName: detail.vendorName,
      recipient: detail.recipientEmail,
      action,
    });
    if (approval !== "confirmed") return { status: approvalStatus(approval) };
    const sent = await sendEmail(
      detail.recipientEmail,
      message.subject,
      message.body,
      detail.sentMessageId,
    );
    if (!sent.success) return { status: "failed" };
    messageId = sent.messageId;
  }

  try {
    insertGdprCaseEvent(
      caseId,
      action === "reminder" ? "reminder_sent" : "followup_sent",
      { subject: message.subject, body: message.body, messageId },
    );
    return { status: "sent", messageId };
  } catch {
    return { status: "sent_event_failed", messageId };
  }
}
