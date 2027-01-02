/** Bundle the website's company catalogue for offline use. */
import Database from "better-sqlite3";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { APP_CONFIG } from "../src/shared/config";

const CATALOGUE_URL = `${APP_CONFIG.WEBSITE}/data/companies.json`;
const RESOURCES = join(import.meta.dirname, "../resources");

const company = z.object({
  slug: z.string().regex(/\S/),
  name: z.string().regex(/\S/),
  domains: z.array(z.string()),
  runs: z.array(z.string()).optional(),
  categories: z.array(z.string()).optional(),
  address: z.string().optional(),
  web: z.string().optional(),
  webform: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  quality: z.string().optional(),
  comments: z.array(z.string()).optional(),
  suggestedTransportMedium: z.string().optional(),
});

async function main() {
  const response = await fetch(CATALOGUE_URL, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Failed to fetch ${CATALOGUE_URL}: HTTP ${response.status}`);
  const companies = z.array(company).min(1).parse(await response.json());

  // Only replace the bundled database after the entire catalogue imports successfully.
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE companies (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      runs TEXT,
      categories TEXT,
      domains TEXT,
      address TEXT,
      web TEXT,
      webform TEXT,
      email TEXT,
      phone TEXT,
      quality TEXT,
      comments TEXT,
      suggested_transport_medium TEXT
    );`);

  const insert = db.prepare(
    "INSERT INTO companies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const c of companies) {
    insert.run(
      c.slug,
      c.name,
      c.runs ? JSON.stringify(c.runs) : null,
      c.categories ? JSON.stringify(c.categories) : null,
      c.domains.length ? c.domains.join(",") : null,
      c.address ?? null,
      c.web ?? null,
      c.webform ?? null,
      c.email ?? null,
      c.phone ?? null,
      c.quality ?? null,
      c.comments ? JSON.stringify(c.comments) : null,
      c.suggestedTransportMedium ?? null,
    );
  }

  db.exec(`
    CREATE INDEX idx_companies_domains ON companies(domains);
    CREATE INDEX idx_companies_name ON companies(name);
  `);
  mkdirSync(RESOURCES, { recursive: true });
  writeFileSync(join(RESOURCES, "companies.db"), db.serialize());
  db.close();
  console.log(`Wrote ${companies.length} companies to resources/companies.db`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
