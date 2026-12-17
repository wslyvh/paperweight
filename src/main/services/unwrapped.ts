import { getBreachLookup } from "./breaches";
import { companyIdSql, findingCompanyCounts } from "./pii";
import { PERSONAL_DOMAINS } from "@paperweight/analysis/contracts";
import type { Unwrapped } from "@shared/ipc";
import { getDb } from "../db";
import { getFootprintStats, getImpactStats } from "./stats";

const nostalgia: Record<string, string> = {
  "neopets.com": "Feed Your Neopet",
  "icq.com": "ICQ: Uh-oh!",
  "hyves.nl": "Hyves: Krabbels",
  "myspace.com": "Myspace Top 8",
  "deviantart.com": "DeviantArt Days",
  "foursquare.com": "Foursquare: Almost Mayor",
  "skype.com": "Skype: Can You Hear Me?",
  "livejournal.com": "Dear LiveJournal",
  "photobucket.com": "Photobucket Memories",
  "geocities.com": "Under Construction",
  "friendster.com": "Friendster Reunion",
  "habbo.com": "Habbo Check-in",
  "last.fm": "Still Scrobbling",
  "flickr.com": "Flickr Flashback",
  "digg.com": "Can You Digg It?",
  "tumblr.com": "Reblogged on Tumblr",
  "newgrounds.com": "Newgrounds Flashback",
  "blogger.com": "Dear Blogger",
  "runescape.com": "RuneScape Days",
  "clubpenguin.com": "Club Penguin Reunion",
  "miniclip.com": "Miniclip Break",
  "secondlife.com": "Second Life",
  "soundcloud.com": "SoundCloud Days",
  "napster.com": "Napster: Trading MP3s",
  "pandora.com": "Pandora Radio",
  "grooveshark.com": "Grooveshark Radio",
  "stumbleupon.com": "StumbleUpon Shuffle",
  "delicious.com": "Delicious Bookmarks",
  "yahoogroups.com": "Yahoo Groups",
};

const recentServices: Record<string, string> = {
  "strava.com": "Touch Grass",
  "tiktok.com": "For You",
  "snapchat.com": "Snap Back",
  "discord.com": "Another Day, Another Server",
  "zoom.us": "You’re on Mute",
  "openai.com": "Prompt Engineer",
  "cursor.com": "Vibe Coder",
  "lovable.dev": "Vibe Coder",
};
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
 min(CASE WHEN m.type='update' THEN m.date END) AS notice,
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
      notice: number | null;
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
        promotions: number;
        latest: number;
        contacts: number;
      }
    >();
    const modern = new Set<string>();
    const memories = new Set<string>();
    let purchase = 0,
      social = 0;
    const matched = new Set<string>();
    const examples: { name: string; year: number }[] = [];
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
      if (
        r.latest >= Date.UTC(2021, 0) &&
        Object.hasOwn(recentServices, r.root_domain)
      )
        modern.add(recentServices[r.root_domain]);
      if (
        r.firstBusiness < Date.UTC(2015, 0) &&
        Object.hasOwn(nostalgia, r.root_domain)
      )
        memories.add(nostalgia[r.root_domain]);
      const id = r.identity;
      if (!companies.has(id))
        companies.set(id, {
          name: r.name.slice(0, 48),
          year: new Date(r.firstBusiness).getUTCFullYear(),
          promotions: 0,
          latest: 0,
          contacts: 0,
        });
      const company = companies.get(id)!;
      company.promotions += r.promotions;
      company.latest = Math.max(company.latest, r.latest);
      company.contacts += r.contacts;
      if (!lookup || matched.has(id)) continue;
      const hit = lookup
        .find(r.root_domain)
        .find(
          (b) =>
            b.is_verified &&
            !b.is_sensitive &&
            Date.parse(b.breach_date) <= end,
        );
      if (hit) {
        matched.add(id);
        if (examples.length < 3)
          examples.push({
            name: hit.title.slice(0, 48),
            year: Number(hit.breach_date.slice(0, 4)),
          });
      }
    }
    type Story = Unwrapped["privateStory"];
    const firsts: Story["firsts"] = [];
    for (const [field, label] of [
      ["firstBusiness", "First company"],
      ["receipt", "First purchase email"],
      ["network", "First social notification"],
      ["promo", "First promotion"],
      ["notice", "First update"],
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
          name = row.name.slice(0, 48);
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
    let longestId: string | undefined,
      topId: string | undefined,
      singles = 0;
    for (const [id, c] of companies) {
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
    const impact = getImpactStats(db, [start, end]);
    const { uniqueVendors, mailingListCount } = getFootprintStats(db, end);
    return {
      emails,
      yearMail,
      companies: companies.size,
      accounts: uniqueVendors,
      lists: mailingListCount,
      relics: memories.size,
      purchase,
      social,
      privateStory: {
        memories: [...memories, ...modern].slice(0, 2),
        birthday: oldest,
        firsts,
        years,
        longest,
        singles,
        comeback,
        top,
        breaches: lookup ? { count: matched.size, examples } : null,
        details: findingCompanyCounts(db, start, end, eligible),
      },
      first: new Date(oldest).getUTCFullYear(),
      cleaned: impact.emailsDeleted,
      unsub: impact.listsUnsubscribed,
    };
  })();
}
