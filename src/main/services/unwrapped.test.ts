import { vi } from "vitest";
vi.mock("../credentials", () => ({
  emailToFileKey: vi.fn(),
  listAccounts: vi.fn(() => []),
}));
vi.mock("../utils/log", () => {
  const l = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { dbLog: l, syncLog: l, appLog: l };
});

import { getDb, initDb } from "../db";
import { getFootprintStats } from "./stats";
import { unwrapped } from "./unwrapped";
beforeAll(() => initDb(":memory:", "/nonexistent", "/nonexistent"));
it("summarizes only the current local archive, without message or sender fields", () => {
  const db = getDb();
  expect(unwrapped(db)).toBeNull();
  db.exec(`INSERT INTO vendors(id,root_domain,name,company_slug,has_account) VALUES(1,'one.test','Secret','one',1),(2,'two.test','Secret','one',1);
 INSERT INTO messages(id,vendor_id,sender_email,date,type) VALUES('private',1,'secret@one.test',946684800000,'promotion'),('other',2,'secret@two.test',1767225600000,'promotion'),('later',2,'secret@two.test',1893456000000,'promotion'); UPDATE vendors SET has_marketing=1; UPDATE messages SET status='unsubscribed' WHERE id='other'; UPDATE messages SET unsubscribe_url='https://one.test', unsubscribe_method='http'`);
  expect(unwrapped(db)?.privateStory.breaches).toBeNull();
  db.exec(`ATTACH ':memory:' AS breaches;
    CREATE TABLE breaches.breaches(name,title,domain,breach_date,pwn_count,description,data_classes,is_verified,is_sensitive);
    INSERT INTO breaches.breaches VALUES ('X','Catalog One','one.test','2013-01-01',100,'hidden','["Bank account numbers","Passport numbers","Physical addresses"]',1,0),('Y','Catalog Two','two.test','2015-01-01',150,'hidden','["Passwords"]',1,0),('Z','Future','future.test','2027-01-01',1,'','','1',0);
    INSERT INTO breaches.breaches VALUES
      ('A','Before contact','one.test','1999-01-01',1,'','',1,0),
      ('B','Sensitive','one.test','2001-01-01',1,'','',1,1),
      ('C','Unverified','one.test','2002-01-01',1,'','',0,0),
      ('D','Earlier incident','one.test','2003-01-01',1,'','["Email addresses","Passwords","Usernames","Historical passwords"]',1,0),
      ('E','New incident','one.test','2026-01-01',2,'','[]',1,0);
    INSERT INTO pii_findings(message_id,type,value_normalized) VALUES ('private','email','a@test'),('other','email','b@test'),('other','iban','hidden'),('later','national_id','hidden');
    INSERT INTO global.pii_suppressions(type,value_normalized) VALUES ('iban','hidden');`);
  db.exec(`INSERT INTO vendors(id,root_domain,name) VALUES(3,'friend.test','Friend');
    INSERT INTO messages(id,vendor_id,sender_email,date,type) VALUES('friend',3,'friend@test',946684800000,'personal');
    INSERT INTO pii_findings(message_id,type,value_normalized) VALUES('friend','email','private@test');
    INSERT INTO action_log(vendor_id,action_type,message_count,actioned_at) VALUES(1,'trashed',42,1893456000000);`);
  expect(unwrapped(db)).toEqual({
    privateStory: {
      incidents: 4,
      recap: {
        companies: 0, accounts: 0, lists: 0, incidents: 1,
        months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
      breaches: {
        count: 1,
        first: { name: "Earlier incident", year: 2003 },
        latest: { name: "New incident", year: 2026 },
        biggest: { name: "Catalog Two", accounts: 150 },
        critical: "Catalog One",
      },
      details: [{ type: "email", companies: 1, matchedPhones: 0 }],
      top: null,
      memories: [],
      birthday: 946684800000,
      firsts: [
        { name: "Secret", year: 2000, label: "First company" },
        { name: "Secret", year: 2000, label: "First mailing list" },
      ],
      years: [
        { year: 2000, count: 2 },
        { year: 2026, count: 1 },
      ],
      longest: { name: "Secret", year: 2000 },
      singles: 0,
      comeback: null,
    },
    relics: 0,
    purchase: 0,
    social: 0,
    first: 2000,
    emails: 3,
    companies: 1,
    accounts: 2,
    lists: 1,
    yearMail: 1,
    cleaned: 0,
    unsub: 0,
  });
  db.exec(`INSERT INTO whitelist(value) VALUES('one.test')`);
  expect(unwrapped(db)).toMatchObject({ accounts: 1, lists: 0 });

  db.exec(`INSERT INTO vendors(id,root_domain,name,has_account) VALUES(4,'future.test','Later',1);
    INSERT INTO messages(id,vendor_id,sender_email,date,type) VALUES
      ('offer',4,'a@future.test',1767225600000,'promotion'),
      ('order',4,'a@future.test',1798761600000,'purchase')`);
  expect(getFootprintStats(db).uniqueVendors).toBe(3);
  expect(unwrapped(db)?.accounts).toBe(1);
  db.exec(`UPDATE messages SET date=1767225600000 WHERE id='order'`);
  expect(unwrapped(db)?.accounts).toBe(2);
  db.exec(`UPDATE vendors SET has_marketing=1 WHERE id=4;
    UPDATE messages SET unsubscribe_url='https://future.test', unsubscribe_method='http' WHERE id='offer'`);
  expect(unwrapped(db)?.privateStory.recap).toMatchObject({ companies: 1, accounts: 1, lists: 1 });
  db.exec(`INSERT INTO messages(id,vendor_id,sender_email,date,type)
    SELECT 'extra'||value,4,'a@future.test',1798761600000,'promotion' FROM json_each('[1,2,3,4]');
    INSERT INTO pii_findings(message_id,type,value_normalized)
    SELECT id,'postal_code','12345' FROM messages WHERE vendor_id=4 AND id!='offer'`);
  expect(unwrapped(db)?.privateStory.details).toContainEqual({
    type: "postal_code",
    matchedPhones: 0,
    companies: 1,
  });
  db.exec(
    `INSERT INTO pii_findings(message_id,type,value_normalized) VALUES ('private','phone','test-phone'),('other','phone','test-phone')`,
  );
  expect(unwrapped(db)?.privateStory.details).toContainEqual({
    type: "phone", companies: 1, matchedPhones: 0,
  });
  db.exec(
    `INSERT INTO global.profile_phones(number_raw,value_normalized) VALUES('test-phone','test-phone')`,
  );
  expect(unwrapped(db)?.privateStory.details).toContainEqual({
    type: "phone",
    companies: 1,
    matchedPhones: 1,
  });
  db.exec(
    `INSERT INTO vendors(id,root_domain,name) VALUES(5,'recent.test','Recent');`,
  );
  db.prepare(
    `INSERT INTO messages(id,vendor_id,sender_email,date,type) VALUES('recent',5,'mail@recent.test',?,'update')`,
  ).run(Math.min(Date.now(), Date.UTC(2027, 0)) - 1000);
  const story = unwrapped(db)?.privateStory;
  db.exec(
    `INSERT INTO pii_findings(message_id,type,value_normalized,in_footer) VALUES ('private','address','sample',0),('later','address','sample',1)`,
  );
  expect(
    unwrapped(db)?.privateStory.details.some((x) => x.type === "address"),
  ).toBe(true);
  db.exec(
    `INSERT INTO messages(id,vendor_id,sender_email,date,type) VALUES ('winner',1,'a@one.test',1767225600000,'promotion'), ('second',4,'a@future.test',1767225600000,'promotion')`,
  );
  expect(unwrapped(db)?.privateStory.top).toBeNull();
  expect(story?.singles).toBe(1);
  db.exec(`INSERT INTO messages(id,vendor_id,sender_email,date,type)
    VALUES ('social',5,'mail@recent.test',1767225600000,'social')`);
  expect(unwrapped(db)?.privateStory.firsts.map((first) => first.label)).toEqual([
    "First company",
    "First mailing list",
    "First purchase",
    "First social network",
  ]);
});

it("ranks classic services by non-personal mail and excludes one-offs", () => {
  const db = getDb();
  const vendor = db.prepare("INSERT INTO vendors(root_domain, name) VALUES (?, ?)");
  const mail = db.prepare("INSERT INTO messages(id, vendor_id, sender_email, date, type) VALUES (?, ?, 'test@example.org', ?, ?)");
  const seed = (domain: string, count: number, year: number) => {
    const { lastInsertRowid } = vendor.run(domain, domain);
    for (let i = 0; i < count; i++) {
      mail.run(domain + i, lastInsertRowid, Date.UTC(year, 0), "update");
    }
    mail.run(domain + "-personal", lastInsertRowid, Date.UTC(year, 0), "personal");
  };
  seed("yahoogroups.com", 1, 2004);
  seed("neopets.com", 2, 2005);
  seed("hyves.nl", 4, 2009);
  seed("soundcloud.com", 8, 2013);
  seed("skype.com", 3, 2015);
  expect(unwrapped(db)).toMatchObject({
    relics: 2,
    privateStory: { memories: ["Hyves", "Neopets"] },
  });
});
