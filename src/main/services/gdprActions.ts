import { randomUUID } from "node:crypto";
import { detectLanguageFromDomain } from "@shared/gdpr/resolution";
import {
  matchesVendorDomain,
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
  message: { subject: string; body: string };
  inReplyTo?: string;
  reference?: string;
  phoneSuffix?: string;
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

// Retain only failed inserts. A retry runs the original synchronous insert, never the send.
type Recording = { messageId?: string; insert: () => number | void };
const unrecorded = new Map<string, Recording>();

function record<T extends "sent_case_failed" | "sent_event_failed">(scope: (string | number)[], failure: T,
  id?: string, sent?: Recording) {
  const ref = id || randomUUID();
  const key = JSON.stringify([...scope, ref]);
  const entry = sent ?? unrecorded.get(key);
  if (!entry) return { status: "failed" } as const;
  try {
    const caseId = entry.insert();
    unrecorded.delete(key);
    return { status: "sent", caseId: caseId ?? undefined, messageId: entry.messageId } as const;
  } catch {
    if (sent) {
      if (unrecorded.size >= 100) unrecorded.delete(unrecorded.keys().next().value!);
      unrecorded.set(key, entry);
      setTimeout(() => unrecorded.delete(key), 15 * 60_000).unref();
    }
    return { status: failure, messageId: entry.messageId, recoveryId: entry.messageId ? undefined : ref } as const;
  }
}

export async function sendPrivacyRequest(
  options: RequestOptions,
  mailboxEmail: string,
  requestApproval?: RequestOutboundEmailApproval,
): Promise<PrivacyRequestResult> {
  await requirePro();
  const { vendorId, companyKey, requestType, recordOnly, sentMessageId } = options;
  const { vendor, active, defaults } = requestContext(vendorId, companyKey, requestType, mailboxEmail);
  if (active) return { status: "active_case_exists" };
  const scope = [mailboxEmail, vendorId, companyKey, requestType];
  if (recordOnly || sentMessageId) return record(scope, "sent_case_failed", sentMessageId);
  const recipient = options.recipient ?? defaults.recipient;
  if (!validRecipient(recipient)) return { status: "no_recipient" };
  const requester = options.requester ?? defaults.requester;
  if (!validAddress(requester) || requester !== defaults.requester) return { status: "failed" };
  // A prepared desktop or batch request may have deliberately cleared its reference.
  const fields = options.requester === undefined
    ? relationshipFields(getCompanyRelationship(vendorId), requester) : options;
  const reference = options.reference ?? fields.reference;
  const phoneSuffix = fields.phoneSuffix;
  const message = buildRequestEmail({
    ...options, requester, recipient, reference, phoneSuffix,
    language: options.language ?? defaults.language,
    userName: options.userName ?? getSetting("userName") ?? "",
  });

  if (!requestApproval) return { status: "approval_unavailable" };
  const approval = await requestApproval({
    message, reference, phoneSuffix,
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
  const messageId = sent.messageId;
  const input = {
    vendorId, requestType, accountEmail: requester, recipientEmail: recipient,
    sentMessageId: messageId, openedAt: Date.now(), subject: message.subject, body: message.body,
  };
  return record(scope, "sent_case_failed", messageId, { messageId, insert: () => createGdprCase(input).id });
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

  const scope = [mailboxEmail, caseId, action, detail.recipientEmail];
  if (recordOnly || sentMessageId) return record(scope, "sent_event_failed", sentMessageId);
  if (!matchesVendorDomain(detail.recipientEmail, detail.vendorDomain)) {
    const contact = detail.vendorDomain ? getRequestContact(detail.vendorDomain) : undefined;
    if (!contact || contact.vendor.id !== detail.vendorId || !validRecipient(detail.recipientEmail)
      || contact.company?.email?.trim() !== detail.recipientEmail) {
      return { status: "recipient_mismatch" };
    }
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

  if (!requestApproval) return { status: "approval_unavailable" };
  const approval = await requestApproval({
    message, inReplyTo: detail.sentMessageId,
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
  const messageId = sent.messageId;

  const event = { subject: message.subject, body: message.body, messageId };
  return record(scope, "sent_event_failed", messageId, {
    messageId, insert: () => { insertGdprCaseEvent(caseId, action === "reminder" ? "reminder_sent" : "followup_sent", event); },
  });
}
