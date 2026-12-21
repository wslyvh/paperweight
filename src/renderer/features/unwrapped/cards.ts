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
function total(n: number) {
  if (n < 1000) return band(n, 2);
  const step = n < 10000 ? 100 : 1000;
  return (Math.floor(n / step) * step) / 1000 + "k+";
}

type Fact = [lead: string, highlight: string, tail?: string];
interface Footprint {
  months?: number[];
  breached?: number;
  phones?: number;
  singles?: number;
  promotions?: number;
}

function factsFor(
  d: Omit<Unwrapped, "privateStory">,
  name: string,
  { breached = 0, phones = 0, singles = 0, promotions = 0 }: Footprint,
) {
  const facts: Fact[] = [];
  const milestone = milestoneFor(d.first);
  if (name === "Digital Archaeologist" || (!milestone && d.relics >= 2))
    facts.push(["", `${d.relics} internet relics`, "discovered"]);
  else if (d.first >= 2000 && d.first < 2004) facts.push(["You survived the", "dial-up era"]);
  else if (milestone) facts.push(["Your oldest email predates", milestone]);

  // Keep small sensitive groups off the public card.
  if (breached >= 10)
    facts.push(["", `${band(breached)} companies`, "have been breached"]);
  else if (phones >= 10)
    facts.push(["", `${band(phones)} companies`, "had your phone number"]);
  else if (singles >= 10)
    facts.push(["", `${band(singles, 2)} companies`, "emailed you only once"]);

  if (d.cleaned >= 10)
    facts.push(["", `${band(d.cleaned, 2)} emails`, "deleted"]);
  else if (d.unsub > 0) {
    const count = d.unsub < 10 ? d.unsub : band(d.unsub, 2);
    facts.push(["Left", `${count} mailing ${d.unsub === 1 ? "list" : "lists"}`]);
  } else if (promotions >= 10)
    facts.push(["", `${band(promotions, 2)} promotions`, "from one company"]);
  else if (name === "Shopaholic" && d.purchase >= 10)
    facts.push(["", `${band(d.purchase, 2)} emails`, "about purchases"]);
  return facts;
}

export function identityCard(
  d: Omit<Unwrapped, "privateStory">,
  counts: number[],
  identity = score(d),
  footprint: Footprint = {},
) {
  const { name, quip, level } = identity;
  const colors: Record<string, string> = {
    Eraser: "#ff948b",
    "Digital Archaeologist": "#ffd085",
    "Social Butterfly": "#c6abff",
    Shopaholic: "#ffa4ce",
    "Account Collector": "#f9df72",
    "Newsletter Connoisseur": "#73ded9",
    "Digital Hoarder": "#ffb37c",
    "Digital Minimalist": "#9fe88d",
  };
  const months = footprint.months ?? [];
  const monthly = counts.length < 3 && months.some(n => n > 0);
  const activity = monthly ? months : counts;
  const peak = Math.max(1, ...activity);
  return {
    name,
    quip,
    level,
    accent: colors[name],
    monthly,
    activity: activity.map(n => n ? Math.max(1, Math.round(100 * n / peak)) : 0),
    emails: total(d.emails),
    accounts: total(d.accounts),
    lists: total(d.lists),
    facts: factsFor(d, name, footprint),
  };
}

export function drafts(name: string) {
  const url = `https://${link}`;
  const article = /^[aeiou]/i.test(name) ? "an" : "a";
  const message = `I’m ${article} ${name}. Explore your digital footprint and declutter your inbox with Paperweight.`;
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
