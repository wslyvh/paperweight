import { handle } from "./access";
import { IPC } from "@shared/ipc";
import { isUnsubscribeEntry } from "@shared/unsubscribe";
import { isEmailOrDomain, isIntInRange, isString } from "@shared/validation";
import {
  getAllUnsubscribeMethodsForVendor,
  getMessageDetail,
  getMessagesByVendor,
  markListUnsubscribed,
} from "../services/messages";
import { addWhitelistEntry, removeWhitelistEntry, getWhitelistEntries } from "../services/settings";
import { unsubscribeVendor } from "../services/unsubscribe";
import { actionLog } from "../utils/log";

export function registerMessageHandlers(): void {
  handle(IPC.getAllUnsubscribeMethods, (_event, vendorId: unknown) => {
    if (typeof vendorId !== "number") throw new Error("Invalid vendor id");
    return getAllUnsubscribeMethodsForVendor(vendorId);
  });

  handle(IPC.unsubscribeVendor, (_event, vendorId: unknown, entry: unknown) => {
    if (!isIntInRange(vendorId, 1, Number.MAX_SAFE_INTEGER)) throw new Error("Invalid vendor id");
    if (!isUnsubscribeEntry(entry)) throw new Error("Invalid unsubscribe entry");
    return unsubscribeVendor(vendorId, entry);
  });

  handle(IPC.markListUnsubscribed, (_event, vendorId: unknown, url: unknown) => {
    if (typeof vendorId !== "number") throw new Error("Invalid vendor id");
    if (!isString(url) || !url.trim()) throw new Error("Invalid unsubscribe URL");
    markListUnsubscribed(vendorId, url);
  });

  handle(
    IPC.getVendorMessages,
    (_event, vendorId: unknown, limit: unknown) => {
      if (typeof vendorId !== "number") throw new Error("Invalid vendor id");
      if (!isIntInRange(limit, 1, 100)) throw new Error("Invalid limit");
      return getMessagesByVendor(vendorId, limit);
    }
  );

  handle(IPC.getMessageDetail, (_event, messageId: unknown) => {
    if (!isString(messageId) || !messageId.trim()) {
      throw new Error("Invalid message ID");
    }
    return getMessageDetail(messageId);
  });

  handle(IPC.addWhitelistEntry, (_event, value: unknown) => {
    if (!isEmailOrDomain(value)) throw new Error("Invalid value");
    actionLog.info("Whitelist entry added");
    return addWhitelistEntry(value);
  });

  handle(IPC.removeWhitelistEntry, (_event, value: unknown) => {
    if (!isEmailOrDomain(value)) throw new Error("Invalid value");
    actionLog.info("Whitelist entry removed");
    return removeWhitelistEntry(value);
  });

  handle(IPC.getWhitelistEntries, () => getWhitelistEntries());
}
