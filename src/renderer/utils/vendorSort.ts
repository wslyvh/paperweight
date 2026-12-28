import type { VendorQuery } from "@shared/types";

export const VENDOR_SORT_OPTIONS = [
  { value: "message_count", label: "Most emails" },
  { value: "message_count_asc", label: "Least emails" },
  { value: "last_seen", label: "Latest" },
  { value: "last_seen_asc", label: "Oldest" },
  { value: "name", label: "Name" },
];

export function vendorSort(value: string): Pick<VendorQuery, "sortBy" | "sortDir"> {
  return {
    sortBy: value.replace(/_asc$/, ""),
    sortDir: value === "message_count" || value === "last_seen" ? "DESC" : "ASC",
  };
}
