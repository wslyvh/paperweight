import type { UnsubscribeEntry } from "./types";

export type UnsubscribeChoice = UnsubscribeEntry | "automatic";

export interface UnsubscribeResult {
  status: "unsubscribed" | "manual_required" | "not_available" | "failed";
  method?: "one_click" | "email" | "browser";
  url?: string;
  remainingTargets?: number;
  error?: string;
}

export function unsubscribeMethod(entry: UnsubscribeEntry) {
  if (entry.method === "rfc8058") return "one_click";
  return /^mailto:/i.test(entry.url) ? "email" : "browser";
}

const METHOD_PRIORITY = ["rfc8058", "list-unsubscribe", "footer"] as const;

export function isUnsubscribeEntry(value: unknown): value is UnsubscribeEntry {
  return !!value && typeof value === "object" && "url" in value && typeof value.url === "string" &&
    "method" in value && METHOD_PRIORITY.some(method => method === value.method);
}

export function selectUnsubscribe(methods: UnsubscribeEntry[], choice?: UnsubscribeChoice) {
  // Recheck the exact confirmed target. Never substitute another list or transport.
  if (choice !== undefined && choice !== "automatic") {
    return methods.find(m => m.method === choice.method && m.url === choice.url);
  }
  for (const method of METHOD_PRIORITY) {
    const entry = methods.find(m => m.method === method &&
      (choice !== "automatic" || unsubscribeMethod(m) !== "browser"));
    if (entry) return entry;
  }
  return undefined;
}
