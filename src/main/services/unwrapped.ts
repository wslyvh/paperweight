import { getBreachLookup } from "./breaches";
import { companyIdSql, findingCompanyCounts } from "./pii";
import { PERSONAL_DOMAINS } from "@paperweight/analysis/contracts";
import type { Unwrapped } from "@shared/ipc";
import { getDb } from "../db";
import { getFootprintStats, getImpactStats } from "./stats";

// Display names only. The saved social classification decides eligibility.
const socialNames = new Map([
  ["linkedin.com", "LinkedIn"],
  ["facebookmail.com", "Facebook"],
  ["facebook.com", "Facebook"],
  ["instagram.com", "Instagram"],
  ["threads.net", "Threads"],
  ["twitter.com", "Twitter"],
  ["x.com", "X"],
  ["redditmail.com", "Reddit"],
  ["reddit.com", "Reddit"],
  ["discord.com", "Discord"],
  ["meetup.com", "Meetup"],
  ["strava.com", "Strava"],
  ["pinterest.com", "Pinterest"],
  ["tiktok.com", "TikTok"],
  ["snapchat.com", "Snapchat"],
  ["nextdoor.com", "Nextdoor"],
  ["nextdoor.nl", "Nextdoor"],
  ["mastodon.social", "Mastodon"],
  ["bsky.app", "Bluesky"],
  ["youtube.com", "YouTube"],
  ["twitch.tv", "Twitch"],
  ["tumblr.com", "Tumblr"],
  ["quora.com", "Quora"],
  ["goodreads.com", "Goodreads"],
  ["couchsurfing.org", "Couchsurfing"],
  ["couchsurfing.com", "Couchsurfing"],
  ["foursquare.com", "Foursquare"],
  ["xing.com", "XING"],
  ["telegram.org", "Telegram"],
  ["whatsapp.com", "WhatsApp"],
  ["tinder.com", "Tinder"],
  ["bumble.com", "Bumble"],
  ["hyves.nl", "Hyves"],
]);

const nostalgia = new Map([
  ["neopets.com", "Neopets"],
  ["icq.com", "ICQ"],
  ["hyves.nl", "Hyves"],
  ["myspace.com", "Myspace"],
  ["deviantart.com", "DeviantArt"],
  ["foursquare.com", "Foursquare"],
  ["skype.com", "Skype"],
  ["livejournal.com", "LiveJournal"],
  ["photobucket.com", "Photobucket"],
  ["geocities.com", "GeoCities"],
  ["friendster.com", "Friendster"],
  ["habbo.com", "Habbo"],
  ["last.fm", "Last.fm"],
  ["flickr.com", "Flickr"],
  ["digg.com", "Digg"],
  ["tumblr.com", "Tumblr"],
  ["newgrounds.com", "Newgrounds"],
  ["blogger.com", "Blogger"],
  ["runescape.com", "RuneScape"],
  ["clubpenguin.com", "Club Penguin"],
  ["miniclip.com", "Miniclip"],
  ["secondlife.com", "Second Life"],
  ["napster.com", "Napster"],
  ["pandora.com", "Pandora"],
  ["grooveshark.com", "Grooveshark"],
  ["stumbleupon.com", "StumbleUpon"],
  ["delicious.com", "Delicious"],
  ["yahoogroups.com", "Yahoo Groups"],
]);

// Unwrapped ranks reported data classes by how hard the information is to replace.
// Count each category once so several password fields cannot outweigh a passport.
function breachImpact(classes: string[]) {
  const has = (...names: string[]) => names.some((name) => classes.includes(name));
  let impact = 0;
  if (has("Biometric data", "Social security numbers", "Passport numbers",
    "Government issued IDs", "Driver's licenses")) impact += 16;
  if (has("Bank account numbers", "Financial transactions", "Taxation records")) impact += 8;
  if (has("Personal health data", "Health insurance information")) impact += 8;
  if (has("Physical addresses", "Geographic locations")) impact += 4;
  if (has("Dates of birth", "Phone numbers", "Credit cards", "Bank card numbers")) impact += 2;
  if (has("Email addresses", "Passwords", "Historical passwords", "Usernames")) impact += 1;
  return impact;
}

// Snapshot the local archive through 2026 UTC, not the provider's entire mailbox.
export function unwrapped(
  db: ReturnType<typeof getDb> = getDb(),
): Unwrapped | null {
  return db.transaction(() => {
    const start = Date.UTC(1971, 0),
      end = Math.min(Date.now(), Date.UTC(2027, 0) - 1);
    const lookup = getBreachLookup(db);
    const rows = db
      .prepare(
        `SELECT v.id, v.root_domain, v.name, ${companyIdSql("v")} AS identity,
 min(m.date) AS oldest, count(*) AS volume, sum(m.date >= ?) AS recent,
 min(CASE WHEN coalesce(m.type,'') != 'personal' THEN m.date END) AS firstBusiness,
 count(CASE WHEN m.type='promotion' THEN 1 END) AS promotions,
 count(CASE WHEN m.type='purchase' THEN 1 END) AS purchases,
 count(CASE WHEN m.type='social' THEN 1 END) AS socials,
 min(CASE WHEN m.type='purchase' THEN m.date END) AS receipt,
 min(CASE WHEN m.type='social' THEN m.date END) AS network,
 min(CASE WHEN m.type='promotion' THEN m.date END) AS promo,
 max(CASE WHEN coalesce(m.type,'')!='personal' THEN m.date END) AS latest,
 count(CASE WHEN coalesce(m.type,'')!='personal' THEN 1 END) AS contacts
 FROM messages m JOIN vendors v ON v.id=m.vendor_id WHERE m.date BETWEEN ? AND ?
 GROUP BY v.id ORDER BY firstBusiness, v.id`,
      )
      .all(Date.UTC(2026, 0), start, end) as {
      id: number;
      root_domain: string;
      name: string;
      identity: string;
      oldest: number;
      volume: number;
      recent: number;
      firstBusiness: number | null;
      promotions: number;
      purchases: number;
      socials: number;
      receipt: number | null;
      network: number | null;
      promo: number | null;
      latest: number;
      contacts: number;
    }[];
    if (!rows.length) return null;
    const eligible: number[] = [];
    const companies = new Map<
      string,
      {
        name: string;
        year: number;
        firstContact: number;
        promotions: number;
        latest: number;
        contacts: number;
      }
    >();
    const relics = new Map<string, number>();
    let purchase = 0,
      social = 0;
    const incidents = new Map<string, {
      name: string; year: number; at: number; accounts: number; impact: number;
    }>();
    const matched = new Set<string>();
    let oldest = end,
      emails = 0,
      yearMail = 0;
    for (const r of rows) {
      oldest = Math.min(oldest, r.oldest);
      emails += r.volume;
      purchase += r.purchases;
      social += r.socials;
      yearMail += r.recent;
      if (r.firstBusiness === null || PERSONAL_DOMAINS.includes(r.root_domain))
        continue;
      eligible.push(r.id);
      const service = nostalgia.get(r.root_domain);
      if (service && r.firstBusiness < Date.UTC(2015, 0)) {
        relics.set(service, (relics.get(service) ?? 0) + r.contacts);
      }
      const id = r.identity;
      if (!companies.has(id))
        companies.set(id, {
          name: r.name.slice(0, 48),
          firstContact: r.firstBusiness,
          year: new Date(r.firstBusiness).getUTCFullYear(),
          promotions: 0,
          latest: 0,
          contacts: 0,
        });
      const company = companies.get(id)!;
      company.promotions += r.promotions;
      company.latest = Math.max(company.latest, r.latest);
      company.contacts += r.contacts;
      if (!lookup) continue;
      for (const breach of lookup.find(r.root_domain)) {
        const at = Date.parse(breach.breach_date);
        if (!breach.is_verified || breach.is_sensitive || !(at <= end)) continue;
        if (at < company.firstContact) continue;
        matched.add(id);
        if (incidents.has(breach.name)) continue;
        const classes = JSON.parse(breach.data_classes || "[]") as string[];
        incidents.set(breach.name, {
          name: breach.title.slice(0, 48),
          year: new Date(at).getUTCFullYear(),
          at,
          accounts: breach.pwn_count,
          impact: breachImpact(classes),
        });
      }
    }
    const records = [...incidents.values()].sort((a, b) => a.at - b.at);
    const firstBreach = records[0];
    const latest = records[records.length - 1];
    const biggest = records.reduce((a, b) => a.accounts >= b.accounts ? a : b, firstBreach);
    const critical = records.reduce((a, b) => a.impact > b.impact ? a : b, firstBreach);
    type Story = Unwrapped["privateStory"];
    const firsts: Story["firsts"] = [];
    for (const [field, label] of [
      ["firstBusiness", "First company"],
      ["receipt", "First purchase"],
      ["promo", "First mailing list"],
      ["network", "First social network"],
    ] as const) {
      let at = Infinity,
        name = "";
      for (const row of rows) {
        const t = row[field];
        if (
          t !== null &&
          t < at &&
          !PERSONAL_DOMAINS.includes(row.root_domain)
        ) {
          at = t;
          name = field === "network"
            ? socialNames.get(row.root_domain) ?? row.name.slice(0, 48)
            : row.name.slice(0, 48);
        }
      }
      if (name)
        firsts.push({ label, name, year: new Date(at).getUTCFullYear() });
    }
    firsts.sort((a, b) => a.year - b.year);
    const years = db
      .prepare(
        `SELECT CAST(strftime('%Y',date/1000,'unixepoch') AS INTEGER) AS year,count(*) AS count FROM messages WHERE vendor_id IS NOT NULL AND date BETWEEN ? AND ? GROUP BY year ORDER BY year`,
      )
      .all(start, end) as Story["years"];
    const months = Array<number>(12).fill(0);
    const monthly = db.prepare(`
      SELECT CAST(strftime('%m',date/1000,'unixepoch') AS INTEGER) AS month, count(*) AS count
      FROM messages WHERE vendor_id IS NOT NULL AND date BETWEEN ? AND ?
      GROUP BY month
    `).all(Date.UTC(2026, 0), end) as { month: number; count: number }[];
    for (const { month, count } of monthly) months[month - 1] = count;
    let longestId: string | undefined,
      topId: string | undefined,
      singles = 0,
      newCompanies = 0;
    for (const [id, c] of companies) {
      if (c.year === 2026) newCompanies++;
      if (c.contacts === 1) singles++;
      if (
        c.latest >= Date.UTC(2026, 0) &&
        c.year < (longestId ? companies.get(longestId)!.year : 2026)
      )
        longestId = id;
      if (c.promotions > (topId ? companies.get(topId)!.promotions : 1))
        topId = id;
    }
    const oldestCompany = longestId && companies.get(longestId);
    const longest = oldestCompany
      ? { name: oldestCompany.name, year: oldestCompany.year }
      : null;
    const returnMail = db
      .prepare(
        `WITH history AS (
      SELECT ${companyIdSql("v")} AS id,m.date,LAG(m.date) OVER (PARTITION BY ${companyIdSql("v")} ORDER BY m.date) AS previous
      FROM messages m JOIN vendors v ON v.id=m.vendor_id WHERE m.date BETWEEN ? AND ? AND coalesce(m.type,'')!='personal'
      AND v.id IN (SELECT value FROM json_each(?)))
      SELECT id,date-previous AS silence FROM history WHERE previous IS NOT NULL ORDER BY silence DESC LIMIT 1`,
      )
      .get(start, end, JSON.stringify(eligible)) as
      { id: string; silence: number } | undefined;
    const gap = Math.floor((returnMail?.silence ?? 0) / 31556952000);
    const comebackId =
      gap >= 3 && returnMail?.id !== longestId ? returnMail?.id : undefined;
    const comeback = comebackId
      ? { name: companies.get(comebackId)!.name, gap }
      : null;
    const winner =
      topId &&
      topId !== longestId &&
      topId !== comebackId &&
      companies.get(topId);
    const top = winner ? { name: winner.name, count: winner.promotions } : null;
    const memories = [...relics]
      .filter(([, contacts]) => contacts >= 2)
      .sort((a, b) => b[1] - a[1])
      .map(([service]) => service);
    const impact = getImpactStats(db, [start, end]);
    const { uniqueVendors, mailingListCount, newAccounts, newLists } =
      getFootprintStats(db, end, Date.UTC(2026, 0));
    return {
      emails,
      yearMail,
      companies: companies.size,
      accounts: uniqueVendors,
      lists: mailingListCount,
      relics: memories.length,
      purchase,
      social,
      privateStory: {
        memories,
        birthday: oldest,
        firsts,
        years,
        longest,
        singles,
        comeback,
        top,
        incidents: lookup ? records.length : undefined,
        recap: {
          companies: newCompanies,
          accounts: newAccounts,
          lists: newLists,
          months,
          incidents: lookup ? records.filter((row) => row.year === 2026).length : undefined,
        },
        breaches: firstBreach ? {
          count: matched.size,
          first: { name: firstBreach.name, year: firstBreach.year },
          latest: { name: latest.name, year: latest.year },
          biggest: { name: biggest.name, accounts: biggest.accounts },
          critical: critical.impact >= 4 ? critical.name : undefined,
        } : null,
        details: findingCompanyCounts(db, start, end, eligible),
      },
      first: new Date(oldest).getUTCFullYear(),
      cleaned: impact.emailsDeleted,
      unsub: impact.listsUnsubscribed,
    };
  })();
}
