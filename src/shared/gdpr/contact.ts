import type { CompanyRelationship, Vendor, VendorDetail } from "../types";
import { getVendorDomain, isVendorDomain } from "../vendorDomain";
import { detectLanguageFromDomain } from "./resolution";

function isNoReplyEmail(email: string): boolean {
  return /no[-_.]?reply|do[-_.]?not[-_.]?reply/i.test(email.split("@")[0]);
}

export function validAddress(email: string): boolean {
  const [local, domain, extra] = email.split("@");
  return extra === undefined && !!domain && email.length <= 254 && local.length <= 64
    && /^[a-z0-9!#$%&'*+/=?^_{}|~.-]+$/i.test(local) && !/^\.|\.\.|\.$/.test(local)
    && domain.includes(".") && domain.split(".").every(
      part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part),
    );
}

export function validRecipient(email: string): boolean {
  return validAddress(email) && !isNoReplyEmail(email);
}

const privacy = new Set([
  "privacy", "dpo", "gdpr", "rgpd", "dataprotection", "dataprivacy", "datenschutz",
  "datenschutzbeauftragter", "dsb", "fg", "gegevensbescherming", "privacidad", "privacidade", "legal",
]);
const general = new Set([
  "support", "contact", "kontakt", "info", "service", "help", "klantenservice", "contacto", "contato", "assistance",
]);

export function pickGdprContactEmail(
  company: VendorDetail["company"],
  domain: string | undefined,
  senders: VendorDetail["senders"],
): string | undefined {
  if (!isVendorDomain(domain)) return;
  const email = company?.email?.trim();
  if (email && validRecipient(email)) return email;
  const candidates = senders.map(s => s.sender_email?.trim()).filter(e => e && matchesVendorDomain(e, domain));
  const local = (address: string) => address.split("@")[0].toLowerCase();
  return candidates.find(e => privacy.has(local(e)))
    ?? candidates.find(e => general.has(local(e)));
}

export function matchesVendorDomain(address: string, domain?: string): boolean {
  if (!domain || !validRecipient(address)) return false;
  return getVendorDomain(address) === domain.toLowerCase();
}

export function ancientAccountWarning(vendor: Vendor): string | undefined {
  const years = (Date.now() - (vendor.last_seen ?? Date.now())) / (365.25 * 86400000);
  if (!vendor.last_seen || years <= 10 || vendor.message_count < 5) return;
  return `This sender last emailed you over ${Math.round(years)} years ago. They may no longer exist, so it's worth checking before taking any further action.`;
}

export function relationshipFields({ references, phoneSuffix }: CompanyRelationship, requester: string) {
  const match = references.find(row => row.address === requester.toLowerCase());
  return {
    reference: match?.accountReference ?? match?.transactionReference,
    phoneSuffix,
  };
}

export function requestContactDefaults(
  { vendor, company, senders, receivedAddresses }: Pick<VendorDetail, "vendor" | "company" | "senders" | "receivedAddresses">,
  mailbox: string,
) {
  return {
    requester: vendor.account_email ?? receivedAddresses[0]?.address ?? mailbox,
    recipient: pickGdprContactEmail(company, vendor.root_domain, senders) ?? "",
    language: detectLanguageFromDomain(vendor.root_domain),
  };
}
