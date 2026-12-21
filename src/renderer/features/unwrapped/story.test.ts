import { it, expect } from "vitest";
import { score } from "./scoring";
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
  for (const [i, first] of [
    2023, 2019, 2015, 2010, 2005, 2000, 1999,
  ].entries()) {
    expect(score({ ...sample, first }).rank).toBe(i + 1);
    expect(score({ ...sample, first, accounts: 1, emails: 12 }).rank).toBe(
      i + 1,
    );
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
  expect(role({ ...small, cleaned: 23, relics: 5 })).toBe(
    "Digital Archaeologist",
  );
  expect(role({ emails: 900, cleaned: 100, relics: 4 })).toBe(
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
    weight: "700+ kg",
    emails: "100,000+",
    accounts: "1,800+",
    activity: [50, 0, 100],
    facts: [
      ["☎️", "You survived the", "dial-up era"],
      ["📬", "", "840+ mailing lists", "discovered"],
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
    metric: "20k+",
    label: "Deleted",
    quip: "Hasta la vista, data.",
    activity: [100],
  });
});
it("shows a rounded footprint and clutter before any cleanup", () => {
  const d = { ...sample, first: 2004, relics: 0, lists: 540 };
  const facts = identityCard(d, [], score(d), { breached: 37, phones: 24, singles: 347 }).facts;
  expect(facts).toEqual([
    ["📺", "Your oldest email predates", "YouTube"],
    ["🔓", "", "30+ companies", "have been breached"],
    ["📬", "", "540+ mailing lists", "discovered"],
  ]);
});

it("uses matched phones and unsubscribes instead of repeating Eraser deletions", () => {
  const d = { ...sample, relics: 0, cleaned: 20845, unsub: 121 };
  expect(identityCard(d, [], score(d), { phones: 24 }).facts.slice(1)).toEqual([
    ["📱", "", "20+ companies", "had your phone number"],
    ["✂️", "Left", "120+ mailing lists"],
  ]);
});

it("skips duplicates and empty slots for a new newsletter profile", () => {
  const d = { ...sample, first: 2026, emails: 300, accounts: 0, lists: 20, relics: 0 };
  expect(identityCard(d, [300], score(d), { singles: 32 }).facts).toEqual([
    ["👻", "", "30+ companies", "emailed you only once"],
  ]);
});

it("uses companies instead of repeating a single year's total without inventing facts", () => {
  const d = { ...sample, first: 2026, emails: 400, yearMail: 400, companies: 38, accounts: 5, lists: 0, relics: 0 };
  expect(identityCard(d, [400], undefined, { breached: 9, phones: 8 })).toMatchObject({
    label: "Companies", metric: "30+", facts: [],
  });
  expect(identityCard({ ...d, first: 2025 }, [100, 300])).toMatchObject({
    label: "Emails/year", metric: "200+",
  });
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
    expect(decodeURIComponent(href)).toContain(
      "https://paperweight.email/unwrapped",
    );
  }
});

it("awards one Before milestone and counts only decades with mail", () => {
  const profile = { ...sample, first: 2004, accounts: 20, emails: 9000, relics: 0 };
  const counts = Array(23).fill(0);
  counts[0] = counts[22] = 4500;
  expect(score(profile, counts).badges).toEqual(["Before YouTube"]);
  counts[0] = counts[10] = 2250;
  expect(score(profile, counts).badges).toEqual([
    "Before YouTube",
    "Three Decades Online",
  ]);
});
