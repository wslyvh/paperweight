import { vi } from "vitest";
vi.mock("./email", () => ({ sendEmail: vi.fn() }));
vi.mock("../credentials", () => ({ emailToFileKey: vi.fn() }));
vi.mock("../utils/log", () => {
  const l = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { dbLog: l, syncLog: l, appLog: l };
});

import { getDb, initDb } from "../db";
import {
  getVendorDetail,
  enrichVendorCategories,
  matchVendorCompanies,
  getCompanyRelationship,
  queryVendors,
  recomputeAllVendorFlags,
  updateVendorFlags,
  updateVendor,
} from "./vendors";
import { requestDefaults, sendCaseMessage, sendPrivacyRequest } from "./gdprActions";
import { createGdprCase } from "./cases";
import { getDashboardStats } from "./stats";
import { sendEmail } from "./email";
import * as settings from "./settings";
import type { PiiType } from "@shared/types";

function insertVendor(domain: string): number {
  return Number(
    getDb()
      .prepare("INSERT INTO vendors (root_domain, name, message_count) VALUES (?, ?, 1)")
      .run(domain, domain).lastInsertRowid,
  );
}
function insertMsg(
  id: string,
  vid: number,
  domain: string,
  type = "update",
): void {
  getDb()
    .prepare(
      "INSERT INTO messages (id, vendor_id, sender_email, date, type) VALUES (?, ?, ?, 1000, ?)",
    )
    .run(id, vid, `mail@${domain}`, type);
}
function insertFinding(
  messageId: string,
  type: PiiType,
  value: string,
  quoted = 0,
  flags: { footer?: number; selfReference?: number; country?: string } = {},
): void {
  getDb()
    .prepare(
      `INSERT INTO pii_findings (message_id, type, value_normalized, country, in_quoted_text, in_footer, self_reference)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      messageId,
      type,
      value,
      flags.country ?? null,
      quoted,
      flags.footer ?? 0,
      flags.selfReference ?? 0,
    );
}

function listedDomains(piiType: PiiType): string[] {
  return queryVendors({ page: 1, limit: 50, piiType }).vendors.map((v) => v.root_domain ?? "");
}

beforeAll(() => {
  initDb(":memory:", "/nonexistent", "/nonexistent");
  getDb().exec(`
    ATTACH DATABASE ':memory:' AS companies;
    CREATE TABLE companies.companies (
      slug TEXT PRIMARY KEY,
      domains TEXT,
      name TEXT,
      categories TEXT, address TEXT, web TEXT, webform TEXT, email TEXT, phone TEXT,
      runs TEXT, comments TEXT, suggested_transport_medium TEXT
    );
  `);
});
beforeEach(() => {
  getDb().exec(
    `DELETE FROM pii_findings;
     DELETE FROM global.pii_suppressions;
     DELETE FROM global.profile_emails;
     DELETE FROM global.profile_phones;
     DELETE FROM global.profile_addresses;
     DELETE FROM global.profile_national_ids;
     DELETE FROM global.profile_payments;
     UPDATE global.profile SET country = NULL WHERE id = 1;
     DELETE FROM whitelist;
     DELETE FROM messages;
     DELETE FROM vendors;
     DELETE FROM companies.companies;
     INSERT INTO companies.companies(slug, domains) VALUES
       ('one', 'one.test,shared.test'), ('two', 'shared.test'), ('beta', 'co.id');
     UPDATE companies.companies SET email = 'privacy@beta.co.id' WHERE slug = 'beta';`,
  );
});

// The filter's predicates must stay identical to getVendorPiiSummary's. If they
// drift, the Accounts page promises a company whose detail page shows nothing.
it("keeps the previous account email when an invalid edit is submitted", () => {
  const id = insertVendor("example.test");
  updateVendor(id, { account_email: " alias+shop@example.test " });
  expect(() => updateVendor(id, { account_email: "alias@" })).toThrow(/email/i);
  expect(getDb().prepare("SELECT account_email FROM vendors WHERE id = ?").get(id))
    .toEqual({ account_email: "alias+shop@example.test" });
});

describe("queryVendors piiType filter", () => {
  it("lists a company with a visible finding of that type", () => {
    const vid = insertVendor("acme.com");
    insertMsg("m1", vid, "acme.com");
    insertFinding("m1", "iban", "NL91ABNA0417164300");

    expect(listedDomains("iban")).toEqual(["acme.com"]);
  });

  it("omits a company whose only finding is of another type", () => {
    const vid = insertVendor("acme.com");
    insertMsg("m1", vid, "acme.com");
    insertFinding("m1", "email", "a@b.com");

    expect(listedDomains("iban")).toEqual([]);
  });

  it("omits a company once the value is marked Not mine", () => {
    const vid = insertVendor("acme.com");
    insertMsg("m1", vid, "acme.com");
    insertFinding("m1", "iban", "NL91ABNA0417164300");
    getDb()
      .prepare(
        "INSERT INTO global.pii_suppressions (type, value_normalized) VALUES ('iban', 'NL91ABNA0417164300')",
      )
      .run();

    expect(listedDomains("iban")).toEqual([]);
  });

  it("omits a company whose only finding sits in quoted text", () => {
    const vid = insertVendor("acme.com");
    insertMsg("m1", vid, "acme.com");
    insertFinding("m1", "iban", "NL91ABNA0417164300", 1);

    expect(listedDomains("iban")).toEqual([]);
  });

  it("leaves the result set alone when no type is filtered on", () => {
    const a = insertVendor("acme.com");
    const b = insertVendor("globex.com");
    insertMsg("m1", a, "acme.com");
    insertMsg("m2", b, "globex.com");
    insertFinding("m1", "iban", "NL91ABNA0417164300");

    const all = queryVendors({ page: 1, limit: 50 }).vendors.map((v) => v.root_domain);
    expect(all.sort()).toEqual(["acme.com", "globex.com"]);
  });
});

describe("piiType filter mirrors the summary's exclusions", () => {
  it("does not list a company whose only finding sits in a footer", () => {
    const vid = insertVendor("footeronly.com");
    insertMsg("m1", vid, "footeronly.com");
    insertFinding("m1", "address", "4 sample street sw1a 1aa", 0, { footer: 1 });

    expect(listedDomains("address")).not.toContain("footeronly.com");
  });

  it("does not list a company whose only finding is its own address", () => {
    const vid = insertVendor("selfonly.com");
    insertMsg("m1", vid, "selfonly.com");
    insertFinding("m1", "email", "support@selfonly.com", 0, { selfReference: 1 });

    expect(listedDomains("email")).not.toContain("selfonly.com");
  });

  it("does not list a company when another template established the contact as footer data", () => {
    const vid = insertVendor("templates.example");
    insertMsg("plain", vid, "templates.example");
    insertMsg("footer", vid, "templates.example");
    insertFinding("plain", "address", "4 sample street exampleton");
    insertFinding("footer", "address", "4 sample street exampleton", 0, {
      footer: 1,
    });

    expect(listedDomains("address")).not.toContain("templates.example");
  });

  it("lists an otherwise excluded value when it is in the profile", () => {
    getDb().prepare(
      `INSERT INTO global.profile_addresses (raw, value_normalized)
       VALUES ('4 sample street exampleton', '4 sample street exampleton')`,
    ).run();
    const vid = insertVendor("profile.example");
    insertMsg("profile", vid, "profile.example");
    insertFinding("profile", "address", "4 sample street exampleton", 0, {
      footer: 1,
    });

    expect(listedDomains("address")).toContain("profile.example");
  });
});

describe("piiType filter mirrors the spread rule", () => {
  it("does not list a company whose only finding is spread across its own mail", () => {
    const vid = insertVendor("spread.com");
    for (let i = 0; i < 30; i++) {
      insertMsg(`sp-m${i}`, vid, "spread.com");
      insertFinding(`sp-m${i}`, "address", "4 sample street exampleton");
    }
    // Over the absolute threshold: the summary hides it, so the filter must too.
    expect(listedDomains("address")).not.toContain("spread.com");
  });

  it("still lists a company whose finding stays under both thresholds", () => {
    const vid = insertVendor("occasional.com");
    for (let i = 0; i < 30; i++) insertMsg(`oc-m${i}`, vid, "occasional.com");
    insertFinding("oc-m0", "address", "9 other road exampleton");

    expect(listedDomains("address")).toContain("occasional.com");
  });

  it("lists a spread-hidden value when it is in the profile", () => {
    getDb().prepare(
      `INSERT INTO global.profile_addresses (raw, value_normalized)
       VALUES ('4 sample street exampleton', '4 sample street exampleton')`,
    ).run();
    const vid = insertVendor("profile-spread.com");
    for (let i = 0; i < 30; i++) {
      insertMsg(`profile-spread-${i}`, vid, "profile-spread.com");
      insertFinding(
        `profile-spread-${i}`,
        "address",
        "4 sample street exampleton",
      );
    }

    expect(listedDomains("address")).toContain("profile-spread.com");
  });
});

describe("Accounts observed-data inclusion", () => {
  function accountDomains(): string[] {
    return queryVendors({ page: 1, limit: 50, filter: "accounts" }).vendors.map(
      (vendor) => vendor.root_domain ?? "",
    );
  }

  it("includes a personal-typed vendor with a visible non-email finding", () => {
    const vendor = insertVendor("observed.example");
    insertMsg("observed", vendor, "observed.example", "personal");
    insertFinding("observed", "address", "4 sample street exampleton");

    const result = queryVendors({ page: 1, limit: 50, filter: "accounts" });
    expect(result.vendors.map((row) => row.root_domain)).toContain("observed.example");
  });

  it("does not promote an email-only vendor", () => {
    const vendor = insertVendor("email-only.example");
    insertMsg("email-only", vendor, "email-only.example", "personal");
    insertFinding("email-only", "email", "person@example.test");

    expect(accountDomains()).not.toContain("email-only.example");
  });

  it("does not promote hard-excluded or suppressed findings", () => {
    const footer = insertVendor("footer.example");
    insertMsg("footer", footer, "footer.example", "personal");
    insertFinding("footer", "address", "4 sample street exampleton", 0, {
      footer: 1,
    });

    const suppressed = insertVendor("suppressed.example");
    insertMsg("suppressed", suppressed, "suppressed.example", "personal");
    insertFinding("suppressed", "phone", "+31610000003");
    getDb()
      .prepare(
        "INSERT INTO global.pii_suppressions (type, value_normalized) VALUES ('phone', '+31610000003')",
      )
      .run();

    expect(accountDomains()).toEqual([]);
  });

  it("does not promote contact data established by another footer template", () => {
    const vendor = insertVendor("templates.example");
    insertMsg("plain", vendor, "templates.example", "personal");
    insertMsg("footer", vendor, "templates.example", "personal");
    insertFinding("plain", "phone", "+31201234567");
    insertFinding("footer", "phone", "+31201234567", 0, { footer: 1 });

    expect(accountDomains()).not.toContain("templates.example");
  });

  it("does not promote a foreign-only ambiguous value once home country is known", () => {
    const first = insertVendor("first.example");
    const second = insertVendor("second.example");
    const foreign = insertVendor("foreign.example");
    insertMsg("home-1", first, "first.example", "unknown");
    insertMsg("home-2", second, "second.example", "unknown");
    insertMsg("foreign", foreign, "foreign.example", "unknown");
    insertFinding("home-1", "phone", "+31610000004", 0, { country: "NL" });
    insertFinding("home-2", "phone", "+31610000004", 0, { country: "NL" });
    insertFinding("foreign", "phone", "+919100000004", 0, { country: "IN" });
    getDb()
      .prepare("UPDATE global.profile SET country = 'NL' WHERE id = 1")
      .run();

    expect(accountDomains()).not.toContain("foreign.example");
    expect(listedDomains("phone")).toContain("foreign.example");
  });

  it("promotes a foreign-format value when it is in the profile", () => {
    getDb().exec(
      `INSERT INTO global.profile_phones (number_raw, value_normalized)
       VALUES ('+919100000004', '+919100000004');
       UPDATE global.profile SET country = 'NL' WHERE id = 1;`,
    );
    const vendor = insertVendor("profile-foreign.example");
    insertMsg("profile-foreign", vendor, "profile-foreign.example", "unknown");
    insertFinding("profile-foreign", "phone", "+919100000004", 0, {
      country: "IN",
    });

    const result = queryVendors({ page: 1, limit: 50, filter: "accounts" });
    expect(result.vendors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          root_domain: "profile-foreign.example",
          hasNotablePii: true,
        }),
      ]),
    );
  });

  it("does not promote a frequent identifier confined to one company", () => {
    const vendor = insertVendor("invoice.example");
    for (let i = 0; i < 20; i++) {
      insertMsg(`invoice-${i}`, vendor, "invoice.example", "unknown");
      insertFinding(`invoice-${i}`, "iban", "NL91ABNA0417164300", 0, {
        country: "NL",
      });
    }

    expect(accountDomains()).not.toContain("invoice.example");
    expect(listedDomains("iban")).toContain("invoice.example");
  });

  it("promotes a frequent identifier when it spans companies", () => {
    const first = insertVendor("first.example");
    const second = insertVendor("second.example");
    for (let i = 0; i < 20; i++) {
      insertMsg(`shared-${i}`, first, "first.example", "personal");
      insertFinding(`shared-${i}`, "iban", "NL91ABNA0417164300", 0, {
        country: "NL",
      });
    }
    insertMsg("shared-other", second, "second.example", "personal");
    insertFinding("shared-other", "iban", "NL91ABNA0417164300", 0, {
      country: "NL",
    });

    expect(accountDomains()).toEqual(
      expect.arrayContaining(["first.example", "second.example"]),
    );
  });
});

describe("vendor risk policy", () => {
  it("uses the displayed risk policy for filtering and sorting", () => {
    const high = insertVendor("high.example");
    const medium = insertVendor("medium.example");
    const low = insertVendor("low.example");
    insertMsg("high", high, "high.example", "purchase");
    insertMsg("medium", medium, "medium.example");
    insertMsg("low", low, "low.example");
    getDb()
      .prepare("UPDATE vendors SET category_id = 'entertainment' WHERE id = ?")
      .run(low);

    const mediumResults = queryVendors({
      page: 1,
      limit: 50,
      risk: "medium",
    }).vendors;
    expect(mediumResults.map((vendor) => vendor.root_domain)).toEqual([
      "medium.example",
    ]);

    const sorted = queryVendors({
      page: 1,
      limit: 50,
      sortBy: "risk",
      sortDir: "ASC",
    }).vendors;
    expect(sorted.map((vendor) => vendor.root_domain)).toEqual([
      "high.example",
      "medium.example",
      "low.example",
    ]);
  });
});

it("repairs only stale flags and clears the last message's flags on targeted removal", () => {
  const d = getDb();
  const id = insertVendor("shop.example");
  const empty = insertVendor("history.example");
  insertMsg("order", id, "shop.example", "purchase");
  insertMsg("offer", id, "shop.example", "promotion");
  d.exec(`UPDATE messages SET unsubscribe_method = 'footer', unsubscribe_url = 'https://shop.example/out'
          WHERE id = 'offer'`);
  d.prepare("UPDATE vendors SET has_marketing = 1 WHERE id = ?").run(empty);
  const flags = d.prepare("SELECT has_marketing, has_account FROM vendors WHERE id = ?");
  recomputeAllVendorFlags();
  expect(flags.get(id)).toEqual({ has_marketing: 1, has_account: 1 });
  expect(flags.get(empty)).toEqual({ has_marketing: 1, has_account: 0 });
  recomputeAllVendorFlags();
  expect(d.prepare("SELECT changes()").pluck().get()).toBe(0);

  d.exec("DELETE FROM messages");
  updateVendorFlags(id);
  expect(flags.get(id)).toEqual({ has_marketing: 0, has_account: 0 });
});

describe("Mailing Lists actionability", () => {
  it("counts each active subscription once, even when only some messages qualify", () => {
    const active = insertVendor("active.example");
    const stopped = insertVendor("stopped.example");
    const old = insertVendor("old.example");
    const d = getDb();
    const insert = d.prepare(`
      INSERT INTO messages (id, vendor_id, sender_email, date, type, unsubscribe_method, unsubscribe_url)
      VALUES (?, ?, ?, ?, 'promotion', 'rfc8058', 'https://example.test/unsubscribe')
    `);
    const now = Date.now();
    insert.run("old", old, "hello@old.example", 1000);
    insert.run("stopped", stopped, "hello@stopped.example", now);
    insert.run("protected", active, "keep@active.example", now);
    insert.run("first", active, "offers@active.example", now);
    insert.run("second", active, "offers@active.example", now);
    d.prepare("INSERT INTO action_log(vendor_id, action_type, actioned_at) VALUES (?, 'unsubscribed', ?)")
      .run(stopped, now);
    d.exec("INSERT INTO whitelist(value) VALUES ('keep@active.example')");
    const subscriptions = () => queryVendors({ page: 1, limit: 25, activeSubscriptions: true });

    expect(getDashboardStats().activeSubscriptions).toBe(1);
    expect(subscriptions().vendors.map(v => v.id)).toEqual([active]);
    d.exec("UPDATE messages SET status = 'unsubscribed' WHERE sender_email = 'offers@active.example'");
    expect(getDashboardStats().activeSubscriptions).toBe(0);
    expect(subscriptions().total).toBe(0);
  });

  function listDomains(): string[] {
    return queryVendors({
      page: 1,
      limit: 50,
      filter: "lists",
    }).vendors.map((vendor) => vendor.root_domain ?? "");
  }

  it("does not expose promotion-looking mail without an unsubscribe action", () => {
    const vendorId = insertVendor("announcement.example");
    insertMsg("announcement", vendorId, "announcement.example", "promotion");

    updateVendorFlags(vendorId);

    expect(
      getDb()
        .prepare("SELECT has_marketing FROM vendors WHERE id = ?")
        .get(vendorId),
    ).toEqual({ has_marketing: 0 });
    expect(listDomains()).not.toContain("announcement.example");
  });

  it("includes actionable promotion and social mail", () => {
    const promotionVendor = insertVendor("newsletter.example");
    insertMsg("newsletter", promotionVendor, "newsletter.example", "promotion");
    const socialVendor = insertVendor("network.example");
    insertMsg("network", socialVendor, "network.example", "social");
    const setLink = getDb().prepare(
      "UPDATE messages SET unsubscribe_url = ?, unsubscribe_method = 'list-unsubscribe' WHERE id = ?",
    );
    setLink.run("https://example.test/unsubscribe", "newsletter");
    setLink.run("MAILTO:leave@network.example", "network");

    updateVendorFlags(promotionVendor);
    updateVendorFlags(socialVendor);

    const { vendors } = queryVendors({ page: 1, limit: 50, filter: "lists" });
    expect(vendors).toEqual(expect.arrayContaining([
      expect.objectContaining({ root_domain: "newsletter.example", has_mailto_unsub: false }),
      expect.objectContaining({ root_domain: "network.example", has_mailto_unsub: true }),
    ]));
  });
});

it("keeps accounts separate when they share a directory entry", () => {
  for (const domain of ["first.test", "second.test"]) {
    insertMsg(domain, insertVendor(domain), domain);
  }
  getDb().exec("UPDATE vendors SET company_slug = 'shared'");
  expect(() => getVendorDetail("shared")).toThrow();
  for (const domain of ["first.test", "second.test"]) {
    expect(getVendorDetail(domain).allMessages.map(m => m.id)).toEqual([domain]);
  }
});

it("blocks requests and due reminders on legacy suffix groups before catalogue reconciliation", async () => {
  const vendorId = insertVendor("co.id");
  const db = getDb();
  db.exec(`UPDATE vendors SET company_slug = 'beta';
    INSERT INTO messages (id, vendor_id, sender_email, date, type, received_address, account_reference) VALUES
      ('a', ${vendorId}, 'support@alpha.co.id', 1, 'update', 'me@example.test', 'ALPHA'),
      ('b', ${vendorId}, 'privacy@beta.co.id', 2, 'update', 'other@example.test', 'BETA')`);
  const mailbox = "me@example.test";
  const approval = vi.fn(async () => "declined" as const);
  const pro = vi.spyOn(settings, "requirePro").mockResolvedValue(undefined);
  try {
    await expect(sendPrivacyRequest({ vendorId, companyKey: "co.id", requestType: "access" }, mailbox, approval))
      .resolves.toEqual({ status: "no_recipient" });
    const legacy = createGdprCase({ vendorId, requestType: "access", recipientEmail: "privacy@beta.co.id",
      openedAt: Date.now() - 15 * 86400000 });
    await expect(sendCaseMessage(legacy.id, "reminder", mailbox, approval))
      .resolves.toEqual({ status: "recipient_mismatch" });
    expect(approval).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(getVendorDetail("co.id").company).toBeUndefined();
    expect(getCompanyRelationship(vendorId).references).toEqual([]);
    expect(getVendorDetail("co.id").receivedAddresses).toEqual([]);
    matchVendorCompanies();
    expect(db.prepare("SELECT company_slug FROM vendors").pluck().get()).toBeNull();
  } finally {
    pro.mockRestore();
  }
});

it("removes name-only and ambiguous matches and keeps unique domains", () => {
  const db = getDb();
  for (const domain of ["one.test", "shared.test", "other.test"]) insertVendor(domain);
  db.exec("UPDATE vendors SET company_slug = 'two'");
  matchVendorCompanies();
  expect(db.prepare("SELECT company_slug FROM vendors ORDER BY id").pluck().all()).toEqual(["one", null, null]);
});

it("scopes references to the alias and the latest profile-matched phone to the company", () => {
  const db = getDb();
  const id = insertVendor("shop.test");
  for (const [i, value] of ["OLD123", "ABC456", "123456"].entries()) {
    insertMsg(String(i), id, "shop.test");
    db.prepare(`UPDATE messages SET received_address = 'alias@test.example', date = ?,
      account_reference = ?, transaction_reference = ? WHERE id = ?`)
      .run(i + 1, i < 2 ? value : null, i === 2 ? value : null, String(i));
  }
  insertFinding("0", "phone", "+31612345482");
  db.exec("INSERT INTO global.profile_phones (number_raw, value_normalized) VALUES ('+31612345482', '+31612345482')");
  expect(getCompanyRelationship(id)).toEqual({
    references: [{ accountReference: "ABC456", transactionReference: "123456", address: "alias@test.example" }],
    phoneSuffix: "482",
  });
  const defaults = () => requestDefaults(id, "shop.test", "access", "me@test.example").request;
  expect(defaults()).toMatchObject({ reference: "ABC456", phoneSuffix: "482", requester: "alias@test.example" });

  db.exec("UPDATE messages SET received_address = 'other@test.example' WHERE date < 3");
  insertFinding("1", "phone", "+31612345123");
  insertFinding("2", "phone", "+31612345999");
  expect(defaults()).toMatchObject({ reference: "123456", phoneSuffix: "482" });
  db.exec("INSERT INTO global.profile_phones (number_raw, value_normalized) VALUES ('+31612345123', '+31612345123')");
  expect(defaults().phoneSuffix).toBe("123");

  db.exec("UPDATE messages SET received_address = NULL");
  expect(defaults()).toMatchObject({ reference: undefined, phoneSuffix: "123" });
  expect(getCompanyRelationship(insertVendor("unrelated.test")).phoneSuffix).toBeUndefined();
  db.exec("DELETE FROM global.profile_phones");
  expect(defaults().phoneSuffix).toBeUndefined();
});

describe("enrichVendorCategories", () => {
  it("atomically derives matched vendors and resets stale unmatched values", () => {
    getDb()
      .prepare(
        "INSERT INTO companies.companies (slug, categories) VALUES (?, ?)",
      )
      .run("bank", JSON.stringify(["finance"]));
    const matched = insertVendor("bank.example");
    const unmatched = insertVendor("unknown.example");
    getDb()
      .prepare(
        `UPDATE vendors
         SET company_slug = 'bank', category_id = 'entertainment', risk_level = 'low'
         WHERE id = ?`,
      )
      .run(matched);
    getDb()
      .prepare(
        "UPDATE vendors SET category_id = 'shopping', risk_level = 'medium' WHERE id = ?",
      )
      .run(unmatched);

    enrichVendorCategories();

    expect(
      getDb()
        .prepare(
          "SELECT category_id, risk_level FROM vendors WHERE id = ?",
        )
        .get(matched),
    ).toEqual({ category_id: "financial", risk_level: "high" });
    expect(
      getDb()
        .prepare(
          "SELECT category_id, risk_level FROM vendors WHERE id = ?",
        )
        .get(unmatched),
    ).toEqual({ category_id: "unknown", risk_level: "unknown" });
  });

  it("does not rewrite rows when the derived result is unchanged", () => {
    insertVendor("unknown.example");
    enrichVendorCategories();
    const before = (
      getDb().prepare("SELECT total_changes() AS count").get() as {
        count: number;
      }
    ).count;

    enrichVendorCategories();

    const after = (
      getDb().prepare("SELECT total_changes() AS count").get() as {
        count: number;
      }
    ).count;
    expect(after - before).toBe(0);
  });
});
