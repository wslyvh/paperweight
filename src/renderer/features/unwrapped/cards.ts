import { score } from "./scoring";
import type { Unwrapped } from "@shared/ipc";
export const link = "paperweight.email/unwrapped";
function band(n: number, digits = 1) {
  if (n === 0) return "0";
  if (n < 10) return "Under 10";
  const step = 10 ** Math.max(1, Math.floor(Math.log10(n)) + 1 - digits);
  return (Math.floor(n / step) * step).toLocaleString("en-US") + "+";
}
export function identityCard(
  d: Omit<Unwrapped, "privateStory">,
  counts: number[],
  identity = score(d),
) {
  const { name, quip, level, rank, kg, badges } = identity;
  const peak = Math.max(1, ...counts);
  const thousands = Math.floor(d.cleaned / 1000);
  const deleted = thousands
    ? `${d.cleaned % 1000 ? "over " : ""}${thousands}k`
    : band(d.cleaned, 2).toLowerCase();
  const annual = `${band(identity.average, 2)} emails per year`;
  const profiles: Record<string, [string, string]> = {
    Eraser: ["#ff948b", `Deleted ${deleted} emails`],
    "Digital Archaeologist": ["#ffd085", `${d.relics} internet relics`],
    "Social Butterfly": ["#c6abff", `${band(d.social, 2)} social notifications`],
    Shopaholic: ["#ffa4ce", `${band(d.purchase, 2)} shopping emails`],
    "Account Collector": ["#f9df72", d.accounts * 2 > d.emails ? "More than one account per two emails" : `One account per ${Math.round(d.emails / Math.max(1, d.accounts))} emails`],
    "Newsletter Connoisseur": ["#73ded9", `${band(d.lists, 2)} mailing lists`],
    "Digital Hoarder": ["#ffb37c", annual],
    "Digital Minimalist": ["#9fe88d", annual],
  };
  const [accent, fact] = profiles[name];
  return {
    name,
    quip,
    level,
    rank,
    accent,
    fact,
    badges,
    accounts: band(d.accounts, 2),
    activity: counts.map(n => n ? Math.max(1, Math.round(100 * n / peak)) : 0),
    emails: band(d.emails),
    weight:
      kg < 1 ? "< 1 kg" : kg < 10 ? "< 10 kg" : band(Math.floor(kg)) + " kg",
  };
}

export function drafts(name: string) {
  const url = `https://${link}`;
  const message = `I’m the ${name}. What’s your internet personality?`;
  const post = encodeURIComponent(`${message} #PaperweightUnwrapped\n${url}`);
  const chat = encodeURIComponent(`${message}\n${url}`);
  return {
    X: `https://twitter.com/intent/tweet?text=${post}`,
    Bluesky: `https://bsky.app/intent/compose?text=${post}`,
    WhatsApp: `https://wa.me/?text=${chat}`,
    Telegram: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(message)}`,
    Email: `mailto:?subject=Paperweight%20Unwrapped%202026&body=${chat}`,
  };
}
