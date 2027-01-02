import type Database from "better-sqlite3";

export interface BreachRow {
  name: string;
  title: string;
  domain: string;
  breach_date: string;
  pwn_count: number;
  description?: string;
  data_classes?: string;
  is_verified: number;
  is_sensitive: number;
}

// SQLite's default LIKE folds ASCII case only; equality remains case-sensitive.
const foldAscii = (value: string) => value.replace(/[A-Z]/g, (c) => c.toLowerCase());

function subdomainPattern(domain: string): RegExp {
  const pattern = Array.from(foldAscii(`%.${domain}`), (c) => {
    if (c === "%") return ".*";
    if (c === "_") return ".";
    return c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  return new RegExp(`^${pattern}$`, "su");
}

function createLookup(rows: BreachRow[]) {
  // Keep the catalogue position so nested matches and duplicate domains can
  // be returned in the original breach-date order.
  const domains = new Map<string, number[]>();
  const patterns = new Map<number, RegExp>();
  rows.forEach(({ domain }, index) => {
    if (typeof domain !== "string") return;
    if (/[%_]/.test(domain)) {
      patterns.set(index, subdomainPattern(domain));
      return;
    }
    const key = foldAscii(domain);
    const group = domains.get(key);
    if (group) group.push(index);
    else domains.set(key, [index]);
  });
  const matches = new Map<string, BreachRow[]>();
  return {
    find(domain: string): BreachRow[] {
      const cached = matches.get(domain);
      if (cached) return cached;
      const folded = foldAscii(domain);
      const indices = domains.get(folded)?.filter(i => rows[i].domain === domain) ?? [];
      for (let dot = folded.indexOf("."); dot >= 0; dot = folded.indexOf(".", dot + 1)) {
        const group = domains.get(folded.slice(dot + 1));
        if (group) indices.push(...group);
      }
      for (const [i, pattern] of patterns) {
        if (rows[i].domain === domain || pattern.test(folded)) indices.push(i);
      }
      const result = indices.sort((a, b) => a - b).map(i => rows[i]);
      matches.set(domain, result);
      return result;
    },
  };
}

const lookups = new WeakMap<Database.Database, ReturnType<typeof createLookup>>();
export const ON_BREACH_LIST_SQL = "has_breach(vendors.root_domain)";

// The bundled reference data is fixed for this connection. Keep matches in
// memory, including misses; account switches/reopens get a fresh lookup.
export function getBreachLookup(d: Database.Database) {
  const cached = lookups.get(d);
  if (cached) return cached;
  if (!d.prepare("SELECT 1 FROM pragma_database_list WHERE name = 'breaches'").get()) return;
  if (!d.prepare("SELECT 1 FROM breaches.sqlite_master WHERE type = 'table' AND name = 'breaches'").get()) return;

  const rows = d.prepare(`
    SELECT name, title, domain, breach_date, pwn_count, description,
           data_classes, is_verified, is_sensitive
    FROM breaches.breaches ORDER BY breach_date DESC
  `).all() as BreachRow[];
  const lookup = createLookup(rows);
  d.function("has_breach", (domain) =>
    typeof domain === "string" && lookup.find(domain).length > 0 ? 1 : 0,
  );
  d.function("has_breach", (domain, end) =>
    typeof domain === "string" && typeof end === "number" && lookup.find(domain).some(b => Date.parse(b.breach_date) <= end) ? 1 : 0,
  );
  lookups.set(d, lookup);
  return lookup;
}
