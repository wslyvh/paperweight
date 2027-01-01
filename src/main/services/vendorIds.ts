import type { Vendor } from "@shared/types";
import { isVendorDomain } from "@shared/vendorDomain";
import { getDb } from "../db";

export const INVALID_MAIL_TARGET = "A selected group is missing or may contain mail from multiple companies.";

// Older mailboxes may group unrelated companies under one suffix, e.g. co.id.
export function canTargetVendors(ids: number[]): boolean {
  const domains = getDb().prepare("SELECT root_domain FROM vendors WHERE id IN (SELECT value FROM json_each(?))")
    .pluck().all(JSON.stringify(ids)) as string[];
  return domains.length === ids.length && domains.every(isVendorDomain);
}

export function resolveVendorIds(domains: string[]): (number | null)[] {
  // Preserve missing entries so a stale key cannot silently shrink the selection.
  return getDb().prepare(`SELECT v.id FROM json_each(?) k
    LEFT JOIN vendors v ON v.root_domain = k.value ORDER BY k.key`).pluck().all(JSON.stringify(domains)) as (number | null)[];
}

export function resolveActionVendors(domains: string[]): Vendor[] {
  const vendors = getDb().prepare(`SELECT v.* FROM json_each(?) k
    JOIN vendors v ON v.root_domain = k.value ORDER BY k.key`).all(JSON.stringify(domains)) as Vendor[];
  if (vendors.length !== domains.length) throw new Error("Vendor not found");
  return vendors;
}
