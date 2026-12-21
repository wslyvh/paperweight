import type { Unwrapped } from "@shared/ipc";
const levels = [
  "Fresh Spawn",
  "Digital Native",
  "App Generation",
  "Social Era",
  "Internet Veteran",
  "Internet Elder",
  "Internet OG",
];
const eras: [number, string, string][] = [
  [2004, "The Dial-up Era", "Please disconnect. Someone needs to use the phone."],
  [2009, "The Profile Song Era", "Your entire personality was an HTML template."],
  [2014, "The Social Web", "Everything needed a like button."],
  [2020, "There’s an App for That", "You could order anything. Including another subscription."],
  [2023, "Terminally Online", "You’re on mute."],
  [2027, "The AI Era", "Have you tried asking ChatGPT?"],
];
export function birthdayEra(year: number) {
  const [, title, joke] = eras.find(([end]) => year < end)!;
  return { title, joke };
}

const milestones = [
  [2000, "Y2K Survivor"],
  [2004, "Before Gmail"],
  [2005, "Before YouTube"],
  [2007, "Before the iPhone"],
  [2009, "Before Bitcoin"],
  [2010, "Before Instagram"],
  [2016, "Before TikTok"],
  [2022, "Before ChatGPT"],
] as const;
export function milestoneFor(first: number) {
  return milestones.find(([year]) => first < year)?.[1];
}

export function score(d: Omit<Unwrapped, "privateStory">, counts: number[] = []) {
  const { first, emails, accounts, lists, cleaned, relics } = d;
  const rank =
    1 +
    [2023, 2019, 2015, 2010, 2005, 2000].filter((year) => first < year).length;
  const kg = (emails * 0.21 * 0.297 * 80) / 1000;
  const years = Math.max(2, 2026 - first);
  const annual = emails / years;
  const average = Math.round(emails / (2027 - first));
  const { purchase, social } = d;
  const fmt = (n: number) => n.toLocaleString("en-US");
  const pct = (n: number) => `${Math.round((100 * n) / emails)}%`;
  function identity() {
    if (relics >= 5)
      return [
        "Digital Archaeologist",
        "You don’t delete emails. You preserve civilizations.",
        `We found mail from ${relics} classic internet services.`,
      ];
    if (cleaned * 10 > emails + cleaned)
      return [
        "Eraser",
        "Hasta la vista, data.",
        `You cleaned up ${fmt(cleaned)} emails with Paperweight.`,
      ];
    if (annual >= 2500)
      return [
        "Digital Hoarder",
        "You might still need that shipping confirmation.",
        first > 2024
          ? `${fmt(emails)} emails since ${first}.`
          : `You averaged ${fmt(average)} emails a year.`,
      ];
    if (Math.max(purchase, social) * 10 >= emails)
      return purchase >= social
        ? [
            "Shopaholic",
            "Your inbox is a collection of tracking numbers.",
            `${pct(purchase)} of your emails were about purchases.`,
          ]
        : [
            "Social Butterfly",
            "You were invited to everything.",
            `${pct(social)} of your emails came from social platforms.`,
          ];
    if (Math.max(accounts, lists) * 30 >= emails)
      return accounts >= lists
        ? [
            "Account Collector",
            "Some people collect stamps. You collect terms and conditions.",
            `${fmt(accounts)} ${accounts === 1 ? "account" : "accounts"} across ${fmt(emails)} emails.`,
          ]
        : [
            "Newsletter Connoisseur",
            "You subscribe with optimism. You read selectively.",
            `${fmt(lists)} ${lists === 1 ? "mailing list" : "mailing lists"} across ${fmt(emails)} emails.`,
          ];
    return [
      "Digital Minimalist",
      "Just the essentials. And a backup login.",
      accounts
        ? `One account per ${fmt(Math.round(emails / accounts))} emails.`
        : "No accounts found in your mail.",
    ];
  }
  const [name, quip, reason] = identity();
  const decades = new Set<number>();
  counts.forEach((count, i) => {
    if (count > 0) decades.add(Math.floor((first + i) / 10));
  });
  const badges = [
    cleaned >= 10000
      ? "The Great Purge"
      : cleaned >= 1000
        ? "Spring Cleaning"
        : null,
    d.unsub >= 100 ? "Unsubscribe Champion" : null,
    relics >= 2 ? "Time Traveller" : null,
    kg >= 500 ? "Inbox Heavyweight" : null,
    accounts >= 1337 ? "1337" : null,
    d.yearMail >= 10000 ? "Terminally Online" : null,
    milestoneFor(first),
    first === 2026 ? "Still Loading…" : null,
    first <= 2001 ? "Internet Fossil" : null,
    first < 2004 ? "Dial-up Survivor" : null,
    decades.size >= 3 ? "Three Decades Online" : null,
    first >= 2010 && first < 2025 && annual < 200 ? "Touches Grass" : null,
  ]
    .filter((s): s is string => !!s)
    .slice(0, 3);
  return {
    rank,
    average,
    level: levels[rank - 1],
    kg,
    name,
    quip,
    reason,
    badges,
  };
}
