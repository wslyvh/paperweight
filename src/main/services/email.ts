import { requirePro } from "./settings";
import { getProvider } from "../providers/ProviderFactory";
import { actionLog } from "../utils/log";

export interface SendEmailResult {
  success: boolean;
  mailboxUnavailable?: boolean;
  error?: string;
  messageId?: string;
}

export async function sendEmail(
  to: string,
  subject: string,
  body: string,
  inReplyTo?: string,
): Promise<SendEmailResult> {
  await requirePro();
  try {
    const provider = await getProvider();
    const messageId = await provider.sendEmail(to, subject, body, inReplyTo);
    return { success: true, messageId };
  } catch (error) {
    // Provider errors can contain addresses, message bodies or credentials.
    const code = (error as { code?: string } | null)?.code;
    const mailboxUnavailable = ["EAUTH", "ECONNECTION", "ECONNREFUSED", "ENOTFOUND", "EDNS"].includes(code ?? "")
      || (error instanceof Error && /\b401\b|invalid_grant|no .*credentials|no smtp|access token|sender address|fetch failed/i.test(error.message));
    actionLog.error("Email sending failed");
    return { success: false, error: "Could not send email", mailboxUnavailable };
  }
}
