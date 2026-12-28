export interface DeliveryFailure {
  recipient: string;
  originalId: string;
}

// Only act on a permanent, recipient-specific DSN. Never infer failure from
// translated subject lines, quoted body text or the sender's display name.
export function deliveryFailure(status: string, originalHeaders: string, inReplyTo?: string): DeliveryFailure | undefined {
  const originalId = /^Message-ID:\s*(<[^<>\s]+>)/im.exec(originalHeaders)?.[1]
    ?? /^Original-Message-ID:\s*(<[^<>\s]+>)/im.exec(status)?.[1]
    ?? inReplyTo?.trim();
  if (!originalId || !/^<[^<>\s]+>$/.test(originalId)) return;
  for (const block of status.split(/\r?\n\r?\n/)) {
    if (!/^Action:[ \t]*failed[ \t]*$/im.test(block) || !/^Status:[ \t]*5\./im.test(block)) continue;
    const recipient = /^Final-Recipient:[ \t]*rfc822;[ \t]*<?([^<>\s]+@[^<>\s]+)>?/im.exec(block)?.[1];
    if (recipient) return { recipient, originalId };
  }
  return undefined;
}

export function parseDeliveryReport(source: string, inReplyTo?: string): DeliveryFailure | undefined {
  const parts = source.split(/\r?\n--[^\r\n]+\r?\n/);
  const part = (mime: RegExp) => {
    const value = parts.find(p => mime.test(p.split(/\r?\n\r?\n/, 1)[0] ?? ""));
    return value?.replace(/^[\s\S]*?\r?\n\r?\n/, "") ?? "";
  };
  return deliveryFailure(
    part(/^Content-Type:\s*message\/delivery-status\b/im),
    part(/^Content-Type:\s*(?:message\/rfc822|text\/rfc822-headers)\b/im).split(/\r?\n\r?\n/, 1)[0] ?? "",
    inReplyTo,
  );
}
