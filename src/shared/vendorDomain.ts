import { getRootDomain } from "./utils";

// Multi-tenant platforms where each subdomain is a distinct publisher or company.
// For these we use the full sender subdomain as the vendor key rather than stripping to root.
// Kept small and evidence-based — add entries when users report mis-grouped vendors.
const PLATFORM_DOMAINS = new Set([
  // Newsletter platforms — username@platform.com, username = publication
  "substack.com",
  "beehiiv.com",
  "buttondown.email",
  // Support platforms — support@company.platform.com, subdomain = company
  "zendesk.com",
  "intercom-mail.com",
  "freshdesk.com",
  // Catch-all for rare ghost.io sending domain appearances
  "ghost.io",
  // Luma event platform — each org/event gets a dedicated address on a shared subdomain,
  // username is the differentiator (nftplayground@calendar.luma-mail.com → nftplayground.calendar.luma-mail.com).
  // noreply@luma-mail.com (generic platform sender) stays as luma-mail.com.
  "calendar.luma-mail.com",
  "user.luma-mail.com",
]);

// Older databases may have grouped unrelated accounts under a bare suffix.
export function isVendorDomain(domain?: string): boolean {
  return !!domain && !PLATFORM_DOMAINS.has(domain.toLowerCase()) && !!getRootDomain(domain);
}

// Derive the vendor grouping key from a sender email address.
// For normal senders: strip to root domain (e.g. mail.example.com → example.com).
// For platform domains with a subdomain in the email (e.g. support@netlify.zendesk.com):
//   use the full subdomain as the key (netlify.zendesk.com).
// For platform domains where everyone sends from the root (e.g. weekinethereum@substack.com):
//   synthesise a key from the username (weekinethereum.substack.com).
export function getVendorDomain(senderEmail: string): string {
  const atIdx = senderEmail.indexOf("@");
  const domain = atIdx !== -1 ? senderEmail.slice(atIdx + 1).toLowerCase() : senderEmail.toLowerCase();
  const root = getRootDomain(domain);

  // Third case: the email domain itself is a platform subdomain where the username
  // differentiates senders (e.g. nftplayground@calendar.luma-mail.com).
  // Distinct from Zendesk-style where the subdomain IS the company key.
  if (PLATFORM_DOMAINS.has(domain) && domain !== root) {
    if (atIdx !== -1) {
      const username = senderEmail.slice(0, atIdx).toLowerCase();
      return `${username}.${domain}`;
    }
    return domain;
  }

  if (!PLATFORM_DOMAINS.has(root)) return root;

  if (domain !== root) {
    // Subdomain already in the email domain (Zendesk, Intercom, Freshdesk style)
    return domain;
  }

  // Root domain only — differentiate by username (Substack, Beehiiv style)
  if (atIdx !== -1) {
    const username = senderEmail.slice(0, atIdx).toLowerCase();
    return `${username}.${root}`;
  }

  return root;
}
