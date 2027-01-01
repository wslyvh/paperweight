import { randomUUID, createHash } from "node:crypto";
import {
  acceptedContent,
  inputRequired,
  inputResponse,
  type InputRequiredResult,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { PrivacyRequest } from "../shared/types";

type ApprovalResult =
  | "confirmed"
  | "declined"
  | "cancelled"
  | "unavailable";

export const OUTBOUND_EMAIL_UNAVAILABLE_REASON =
  "This MCP client can't show a confirmation prompt. Send this from the Paperweight app.";

const CLIENT_CAPABILITIES_META_KEY = "io.modelcontextprotocol/clientCapabilities";

interface ConfirmationPrompt {
  message: string;
  title: string;
  description: string;
}

export type ConfirmationResolution =
  | { kind: "confirmed" }
  | { kind: "declined" }
  | { kind: "cancelled" }
  | { kind: "unavailable" }
  | { kind: "input_required"; result: InputRequiredResult };

export class UserInputRequired extends Error {
  constructor(readonly result: InputRequiredResult) {
    super("User confirmation required");
    this.name = "UserInputRequired";
  }
}

const CONFIRM_KEY = "confirm";

let approvalServer: McpServer | undefined;

export function bindApprovalServer(server?: McpServer) {
  approvalServer = server;
}

interface ClientCapabilityView {
  elicitation?: unknown;
}

function hasFormElicitation(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const elicitation = value as { form?: unknown; url?: unknown };
  return elicitation.form !== undefined
    || elicitation.url !== undefined
    || Object.keys(elicitation).length === 0;
}

function capabilitiesFromUnknown(value: unknown): ClientCapabilityView | undefined {
  if (!value || typeof value !== "object") return undefined;
  return value as ClientCapabilityView;
}

function declaredCapabilities(context: ServerContext): ClientCapabilityView | undefined {
  const envelope = context.mcpReq.envelope;
  if (envelope && typeof envelope === "object") {
    const record = envelope as Record<string, unknown>;
    const namespaced = capabilitiesFromUnknown(record[CLIENT_CAPABILITIES_META_KEY]);
    if (namespaced) return namespaced;
    const camel = capabilitiesFromUnknown(record.clientCapabilities);
    if (camel) return camel;
  }
  return capabilitiesFromUnknown(approvalServer?.server.getClientCapabilities());
}

function clientCanConfirm(context: ServerContext): boolean {
  const capabilities = declaredCapabilities(context);
  if (!capabilities) return true;
  return hasFormElicitation(capabilities.elicitation);
}

function confirmationSchema(prompt: ConfirmationPrompt) {
  return z.object({
    confirm: z.boolean().meta({
      title: prompt.title,
      description: prompt.description,
    }),
  });
}

function confirmationView(context: ServerContext, key: string) {
  try {
    return inputResponse(context.mcpReq.inputResponses, key);
  } catch {
    return { kind: "missing" as const };
  }
}

export function resolveUserConfirmation(
  context: ServerContext,
  prompt: ConfirmationPrompt,
  key = CONFIRM_KEY,
): ConfirmationResolution {
  const view = confirmationView(context, key);
  if (view.kind === "elicit") {
    if (view.action === "cancel") return { kind: "cancelled" };
    if (view.action !== "accept") return { kind: "declined" };
  }

  const schema = confirmationSchema(prompt);
  const accepted = acceptedContent(context.mcpReq.inputResponses, key, schema);
  if (accepted?.confirm === true) return { kind: "confirmed" };
  if (view.kind === "elicit") return { kind: "declined" };
  if (!clientCanConfirm(context)) return { kind: "unavailable" };

  try {
    return {
      kind: "input_required",
      result: inputRequired({
        inputRequests: {
          [key]: inputRequired.elicit({
            message: prompt.message,
            requestedSchema: schema,
          }),
        },
      }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

export function requestIdentifierNotice(
  { reference, phoneSuffix }: Pick<PrivacyRequest, "reference" | "phoneSuffix">,
): string {
  return [
    reference && "Includes account reference.",
    phoneSuffix && "Includes last three phone digits.",
  ].filter(Boolean).join(" ");
}

export async function requestOutboundEmailApproval(
  approve: (targets: unknown, prompt: ConfirmationPrompt) => ConfirmationResolution,
  targets: unknown,
  message: string,
): Promise<ApprovalResult> {
  const resolved = approve(targets, {
    message,
    title: "Send email",
    description: "Confirm that Paperweight may send this email.",
  });
  if (resolved.kind === "input_required") throw new UserInputRequired(resolved.result);
  return resolved.kind;
}

// Consume a response before any await, including denied or changed retries.
export function createApprovals() {
  const pending = new Map<string, { digest: string; expires: number }>();
  return (context: ServerContext) => {
    const responses = Object.keys(context.mcpReq.inputResponses ?? {});
    const key = responses[0] ?? `batch_${randomUUID()}`;
    const plan = pending.get(key);
    pending.delete(key);
    return (targets: unknown, prompt: ConfirmationPrompt): ConfirmationResolution => {
      const digest = createHash("sha256").update(JSON.stringify(targets)).digest("hex");
      const now = Date.now();
      if (responses.length && (responses.length !== 1 || plan?.digest !== digest || plan.expires <= now)) {
        return { kind: "declined" };
      }
      const approval = resolveUserConfirmation(context, prompt, key);
      if (approval.kind === "input_required" && !plan) {
        if (pending.size >= 32) pending.delete(pending.keys().next().value!);
        pending.set(key, { digest, expires: now + 300_000 });
      }
      return approval.kind === "confirmed" && !plan ? { kind: "declined" } : approval;
    };
  };
}
