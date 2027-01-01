import { handle } from "./access";
import { IPC } from "@shared/ipc";
import { isString } from "@shared/validation";
import type {
  CreateGdprCaseInput,
  GdprCaseStatus,
  GdprRequestType,
  PrivacyRequest,
} from "@shared/types";
import {
  closeGdprCase,
  createGdprCase,
  escalateGdprCase,
  getGdprCaseById,
  getGdprCaseReplies,
  getUnseenCaseReplyCount,
  linkGdprCaseMessage,
  markGdprCaseViewed,
  queryGdprCases,
  reopenGdprCase,
  unlinkGdprCaseMessage,
} from "../services/cases";
import { requestDefaults, sendCaseMessage, sendPrivacyRequest } from "../services/gdprActions";
import { getActiveEmail } from "../credentials";

function isRequestType(value: unknown): value is GdprRequestType {
  return value === "access" || value === "deletion";
}

export function registerCaseHandlers(): void {
  handle(IPC.requestDefaults, (_e, id, key, type) => {
    const mailbox = getActiveEmail();
    if (!mailbox || typeof id !== "number" || !isString(key) || !isRequestType(type)) {
      throw new Error("Invalid request");
    }
    return requestDefaults(id, key, type, mailbox);
  });

  handle(IPC.sendPrivacyRequest, (_e, request: PrivacyRequest, recovery?: { messageId?: string; recoveryId?: string }) => {
    const mailbox = getActiveEmail();
    if (!mailbox) throw new Error("No mailbox");
    if (!request || !Number.isInteger(request.vendorId) || !isRequestType(request.requestType)
      || !isString(request.companyKey) || !request.companyKey
      || !isString(request.recipient) || !isString(request.requester)
      || !isString(request.language) || !isString(request.userName)
      || (request.reference !== undefined && !isString(request.reference))
      || (request.phoneSuffix !== undefined && (!isString(request.phoneSuffix) || !/^\d{3}$/.test(request.phoneSuffix)))
      || (recovery?.recoveryId !== undefined && !isString(recovery.recoveryId))
      || (recovery?.messageId !== undefined && !isString(recovery.messageId))) {
      throw new Error("Invalid privacy request");
    }
    return sendPrivacyRequest(
      { ...request, recordOnly: !!recovery, sentMessageId: recovery?.messageId ?? recovery?.recoveryId },
      mailbox, recovery ? undefined : async () => "confirmed",
    );
  });

  handle(
    IPC.sendCaseMessage,
    async (_e, caseId: unknown, action: unknown, recordOnly?: unknown, sentMessageId?: unknown) => {
      if (typeof caseId !== "number") throw new Error("Invalid case id");
      if (action !== "reminder" && action !== "followup") throw new Error("Invalid action");
      if (sentMessageId !== undefined && !isString(sentMessageId)) {
        throw new Error("Invalid sent message id");
      }
      const mailbox = getActiveEmail();
      if (!mailbox) throw new Error("No mailbox");
      const skipSend = recordOnly === true || Boolean(sentMessageId);
      return sendCaseMessage(
        caseId,
        action,
        mailbox,
        skipSend ? undefined : async () => "confirmed",
        skipSend,
        isString(sentMessageId) ? sentMessageId : undefined,
      );
    },
  );

  handle(IPC.createGdprCase, (_e, input: CreateGdprCaseInput) =>
    createGdprCase(input),
  );

  handle(IPC.getGdprCase, (_e, id: number) => getGdprCaseById(id));

  handle(
    IPC.queryGdprCases,
    (_e, filter?: { status?: GdprCaseStatus; vendorId?: number }) =>
      queryGdprCases(filter),
  );

  handle(IPC.closeGdprCase, (_e, id: number, outcome: unknown = "resolved") => {
    if (outcome !== "resolved" && outcome !== "dismissed") throw new Error("Invalid case outcome");
    closeGdprCase(id, outcome);
  });

  handle(IPC.reopenGdprCase, (_e, id: number) => reopenGdprCase(id));

  handle(IPC.escalateGdprCase, (_e, id: number) => escalateGdprCase(id));

  handle(IPC.getGdprCaseReplies, (_e, caseId: number) =>
    getGdprCaseReplies(caseId),
  );

  handle(IPC.linkGdprCaseMessage, (_e, caseId: number, messageId: string) =>
    linkGdprCaseMessage(caseId, messageId),
  );

  handle(IPC.unlinkGdprCaseMessage, (_e, caseId: number, messageId: string) =>
    unlinkGdprCaseMessage(caseId, messageId),
  );

  handle(IPC.markGdprCaseViewed, (_e, caseId: number) => markGdprCaseViewed(caseId));

  handle(IPC.getUnseenCaseReplyCount, () => getActiveEmail() ? getUnseenCaseReplyCount() : 0);
}
