import { it, expect } from "vitest";
import { milestoneFor, score } from "./scoring";
import { identityCard, drafts } from "./cards";
const sample = {
  emails: 142832,
  accounts: 1847,
  companies: 2900,
  lists: 843,
  first: 2003,
  yearMail: 789,
  cleaned: 0,
  unsub: 0,
  relics: 5,
  purchase: 0,
  social: 0,
};
it("levels depend only on the earliest year", () => {
  for (const [first, level] of [
    [2023, "Fresh Spawn"],
    [2019, "Digital Native"],
    [2015, "App Generation"],
    [2010, "Social Era"],
    [2005, "Internet Veteran"],
    [2000, "Internet Elder"],
    [1999, "Internet OG"],
  ] as const) {
    expect(score({ ...sample, first }).level).toBe(level);
    expect(score({ ...sample, first, accounts: 1, emails: 12 }).level).toBe(level);
  }
  expect(score({ ...sample, emails: 100000 }).kg).toBeCloseTo(498.96);
});
const role = (changes: Partial<typeof sample>) =>
  score({ ...sample, accounts: 0, lists: 0, relics: 0, ...changes }).name;
it("compares account and list density against all emails", () => {
  expect(role({ emails: 38000, accounts: 1186, lists: 1327 })).toBe(
    "Newsletter Connoisseur",
  );
  expect(role({ emails: 11000, accounts: 653, lists: 500 })).toBe(
    "Account Collector",
  );
  expect(role({ emails: 300, accounts: 10, lists: 10 })).toBe(
    "Account Collector",
  );
  expect(role({ emails: 301, accounts: 10, lists: 10 })).toBe(
    "Digital Minimalist",
  );
});
it("uses archive-wide activity even for small inboxes and breaks ties predictably", () => {
  const small = { emails: 200, purchase: 20, social: 20, lists: 30 };
  expect(role(small)).toBe("Shopaholic");
  expect(role({ ...small, social: 21 })).toBe("Social Butterfly");
  expect(role({ ...small, cleaned: 23 })).toBe("Eraser");
  expect(role({ ...small, cleaned: 23, relics: 4 })).toBe(
    "Digital Archaeologist",
  );
  expect(role({ emails: 900, cleaned: 100, relics: 3 })).toBe(
    "Digital Minimalist",
  );
});
it("uses elapsed years with a two-year floor", () => {
  expect(
    role({ first: 2006, emails: 50000, purchase: 15000, accounts: 2100 }),
  ).toBe("Digital Hoarder");
  expect(role({ first: 2006, emails: 49999 })).toBe("Digital Minimalist");
  expect(score({ ...sample, first: 2024, emails: 6000, relics: 0 })).toMatchObject({
    name: "Digital Hoarder",
    reason: "You averaged 2,000 emails a year.",
  });
  expect(role({ first: 2024, emails: 25000 })).toBe("Digital Hoarder");
  expect(role({ first: 2026, emails: 4999 })).toBe("Digital Minimalist");
});
it("shares one rounded identity without personal findings", () => {
  const profile = { ...sample, privateStory: { top: { name: "PRIVATE CO" } } };
  const card = identityCard(profile, [47611, 0, 95221]);
  expect(card).toMatchObject({
    name: "Digital Archaeologist",
    level: "Internet Elder",
    emails: "142k+",
    accounts: "1.8k+",
    lists: "840+",
    activity: [50, 0, 100],
    facts: [
      ["", "5 internet relics", "discovered"],
    ],
  });
  expect(JSON.stringify(card)).not.toMatch(
    /PRIVATE CO|privateStory|47611|95221|142832|142,832|1847|birthday|breach|843/i,
  );
});
it("separates the cleanup milestone from the character quote", () => {
  const card = identityCard({ ...sample, relics: 0, cleaned: 20845 }, [142832]);
  expect(card).toMatchObject({
    name: "Eraser",
    facts: [
      ["You survived the", "dial-up era"],
      ["", "20,000+ emails", "deleted"],
    ],
    quip: "Hasta la vista, data.",
    activity: [100],
  });
});
it("shows a rounded footprint and clutter before any cleanup", () => {
  const d = { ...sample, first: 2004, relics: 0, lists: 540 };
  const facts = identityCard(d, [], score(d), { breached: 37, phones: 24, singles: 347, promotions: 827 }).facts;
  expect(facts).toEqual([
    ["Your oldest email predates", "YouTube"],
    ["", "30+ companies", "have been breached"],
    ["", "820+ promotions", "from one company"],
  ]);
});

it("uses matched phones and unsubscribes when there are no breaches or deletions", () => {
  const d = { ...sample, relics: 0, cleaned: 0, unsub: 121 };
  expect(identityCard(d, [], score(d), { phones: 24 }).facts.slice(1)).toEqual([
    ["", "20+ companies", "had your phone number"],
    ["Left", "120+ mailing lists"],
  ]);
});

it("skips duplicates and empty slots for a new newsletter profile", () => {
  const d = { ...sample, first: 2026, emails: 300, accounts: 0, lists: 20, relics: 0 };
  expect(identityCard(d, [300], score(d), { singles: 32 }).facts).toEqual([
    ["", "30+ companies", "emailed you only once"],
  ]);
});

it("uses 2026 months for short histories and keeps small groups private", () => {
  const d = { ...sample, first: 2026, emails: 400, yearMail: 400, accounts: 5, lists: 0, relics: 0 };
  const months = [100, 0, 200, 0, 0, 0, 0, 0, 100, 0, 0, 0];
  const footprint = { months, breached: 9, phones: 8 };
  for (const counts of [[400], [100, 400]]) {
    const card = identityCard({ ...d, first: 2027 - counts.length }, counts, undefined, footprint);
    expect(card).toMatchObject({
      monthly: true, activity: [50, 0, 100, 0, 0, 0, 0, 0, 50, 0, 0, 0],
      accounts: "Under 10", lists: "0", facts: [],
    });
  }
  expect(identityCard({ ...d, first: 2024 }, [100, 200, 400], undefined, footprint)).toMatchObject({
    monthly: false, activity: [25, 50, 100],
  });
  expect(identityCard({ ...d, first: 2025, yearMail: 0 }, [400, 0], undefined, { months: Array(12).fill(0) }))
    .toMatchObject({ monthly: false, activity: [100, 0] });
});

it("keeps purchase counts in the facts and the product totals in the main row", () => {
  const d = { ...sample, emails: 10900, accounts: 156, lists: 72, relics: 0, purchase: 2540 };
  expect(identityCard(d, [10900])).toMatchObject({
    name: "Shopaholic", emails: "10k+", accounts: "150+", lists: "70+",
    facts: [
      ["You survived the", "dial-up era"],
      ["", "2,500+ emails", "about purchases"],
    ],
  });
});

it("uses natural articles and invites readers to declutter", () => {
  for (const [name, article] of [["Shopaholic", "a"], ["Eraser", "an"], ["Account Collector", "an"]]) {
    const text = new URL(drafts(name).X).searchParams.get("text");
    expect(text).toContain(`I’m ${article} ${name}.`);
    expect(text).toContain("declutter your inbox");
  }
});

it("keeps public hashtags and private drafts separate", () => {
  const urls = drafts("Digital Archaeologist");
  expect(Object.keys(urls)).toEqual([
    "X",
    "Bluesky",
    "WhatsApp",
    "Telegram",
    "Email",
  ]);
  for (const [target, href] of Object.entries(urls)) {
    const url = new URL(href);
    const text = url.searchParams.get(target === "Email" ? "body" : "text")!;
    expect(text).toContain("Digital Archaeologist");
    expect(text.includes("#PaperweightUnwrapped")).toBe(
      ["X", "Bluesky"].includes(target),
    );
    const destination = target === "Telegram" ? url.searchParams.get("url") : text.split("\n").at(-1);
    expect(destination).toBe("https://paperweight.email/unwrapped");
  }
});

it("uses the first milestone after the oldest email year", () => {
  expect(milestoneFor(1999)).toBe("Y2K");
  expect(milestoneFor(2004)).toBe("YouTube");
  expect(milestoneFor(2005)).toBe("the iPhone");
  expect(milestoneFor(2022)).toBeUndefined();
});
