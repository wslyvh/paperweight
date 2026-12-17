import { score } from "./scoring";
import type { Unwrapped } from "@shared/ipc";
export const link = "paperweight.email/unwrapped";
function band(n: number) {
  if (n === 0) return "0";
  if (n < 10) return "Under 10";
  const step = 10 ** Math.floor(Math.log10(n));
  return (Math.floor(n / step) * step).toLocaleString("en-US") + "+";
}
export function identityCard(
  d: Omit<Unwrapped, "privateStory">,
  identity = score(d),
) {
  const { name, quip, level, rank, kg, badges } = identity;
  return {
    name,
    quip,
    level,
    rank,
    badge: badges[0],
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
