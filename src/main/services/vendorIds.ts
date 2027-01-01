import type { Vendor } from "@shared/types";
import { getDb } from "../db";

export function hasAllVendorIds(ids: number[]): boolean {
  const count = getDb().prepare("SELECT count(*) FROM vendors WHERE id IN (SELECT value FROM json_each(?))")
    .pluck().get(JSON.stringify(ids));
  return count === ids.length;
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
