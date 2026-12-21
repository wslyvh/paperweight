import { milestoneFor, score } from "./scoring";
import type { Unwrapped } from "@shared/ipc";
export const link = "paperweight.email/unwrapped";
export const privacy = "Generated 100% locally on your device.";
function band(n: number, digits = 1) {
  if (n === 0) return "0";
  if (n < 10) return "Under 10";
  const step = 10 ** Math.max(1, Math.floor(Math.log10(n)) + 1 - digits);
  return (Math.floor(n / step) * step).toLocaleString("en-US") + "+";
}
type Fact = [icon: string, lead: string, highlight: string, tail?: string];
type Footprint = { breached?: number; phones?: number; singles?: number; promotions?: number };

function factsFor(
  d: Omit<Unwrapped, "privateStory">,
  name: string,
  { breached = 0, phones = 0, singles = 0, promotions = 0 }: Footprint,
) {
  const facts: Fact[] = [];
  const milestone = milestoneFor(d.first);
  if (d.first < 2000) facts.push(["💾", "Your oldest email predates", "Y2K"]);
  else if (d.first < 2004) facts.push(["☎️", "You survived the", "dial-up era"]);
  else if (milestone) facts.push(["📺", "Your oldest email predates", milestone.replace(/^Before /, "")]);
  else if (d.relics >= 2 && name !== "Digital Archaeologist")
    facts.push(["📦", "", `${d.relics} internet relics`, "discovered"]);

  // Keep small sensitive groups off the public card.
  if (breached >= 10)
    facts.push(["🔓", "", `${band(breached)} companies`, "have been breached"]);
  else if (phones >= 10)
    facts.push(["📱", "", `${band(phones)} companies`, "had your phone number"]);
  else if (singles >= 10)
    facts.push(["👻", "", `${band(singles, 2)} companies`, "emailed you only once"]);

  if (d.cleaned >= 10 && name !== "Eraser")
    facts.push(["🗑️", "", `${band(d.cleaned, 2)} emails`, "deleted"]);
  else if (d.unsub > 0) {
    const count = d.unsub < 10 ? d.unsub : band(d.unsub, 2);
    facts.push(["✂️", "Left", `${count} mailing ${d.unsub === 1 ? "list" : "lists"}`]);
  } else if (d.lists >= 10 && name !== "Newsletter Connoisseur")
    facts.push(["📬", "", `${band(d.lists, 2)} mailing lists`, "discovered"]);
  else if (promotions >= 10)
    facts.push(["📣", "", `${band(promotions, 2)} promotions`, "from one company"]);
  return facts;
}

export function identityCard(
  d: Omit<Unwrapped, "privateStory">,
  counts: number[],
  identity = score(d, counts),
  footprint: Footprint = {},
) {
  const { name, quip, level, rank, kg } = identity;
  const peak = Math.max(1, ...counts);
  const thousands = Math.floor(d.cleaned / 1000);
  const deleted = thousands ? `${thousands}k+` : band(d.cleaned, 2);
  const volume = counts.length === 1
    ? [band(d.companies, 2), "Companies"] as const
    : [band(identity.average, 2), "Emails/year"] as const;
  const profiles: Record<string, [string, string, string]> = {
    Eraser: ["#ff948b", deleted, "Deleted"],
    "Digital Archaeologist": ["#ffd085", String(d.relics), "Relics"],
    "Social Butterfly": ["#c6abff", band(d.social, 2), "Social mail"],
    Shopaholic: ["#ffa4ce", band(d.purchase, 2), "Shop emails"],
    "Account Collector": ["#f9df72", String(Math.round(d.emails / Math.max(1, d.accounts))), "Mail/account"],
    "Newsletter Connoisseur": ["#73ded9", band(d.lists, 2), "Mailing lists"],
    "Digital Hoarder": ["#ffb37c", ...volume],
    "Digital Minimalist": ["#9fe88d", ...volume],
  };
  const [accent, metric, label] = profiles[name];
  return {
    name,
    quip,
    level,
    rank,
    accent,
    metric,
    label,
    facts: factsFor(d, name, footprint),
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
