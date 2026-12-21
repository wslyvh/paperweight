import { getDb } from "../db";
import { getBreachLookup, ON_BREACH_LIST_SQL } from "./breaches";
import type Database from "better-sqlite3";
import { toUtcDayString, utcMidnightMs } from "@shared/formatting";
import type {
  DashboardStats,
  ChartTrend,
  ImpactStats,
  RiskCounts,
  ActivityEntry,
  ActionType,
} from "@shared/types";
import { getSetting } from "./settings";
import { COMPUTED_RISK_CASE } from "./vendors";
import { caseActivityFilter, mapCaseActivityFields } from "./cases";
import { PERSONAL_DOMAINS } from "@paperweight/analysis/contracts";
import { ACCOUNT_TYPES_SQL, actionableListMailSql } from "./messageVocabulary";

function accountFilter(onBreachListSql: string, before = "") {
  const personalDomainFilterStats =
    PERSONAL_DOMAINS.length > 0
      ? `AND (root_domain IS NULL OR root_domain NOT IN (${PERSONAL_DOMAINS.map(() => "?").join(",")}))`
      : "";
  const account = before
    ? `EXISTS (SELECT 1 FROM messages m WHERE m.vendor_id = vendors.id ${before} AND m.type IN (${ACCOUNT_TYPES_SQL}))`
    : "has_account = 1";
  const actionedStats = `(status = 'reviewed' OR EXISTS (SELECT 1 FROM action_log al WHERE al.vendor_id = vendors.id ${before ? "AND al.actioned_at <= @end" : ""} LIMIT 1))`;

  return `(status IS NULL OR status != 'reviewed')
         AND (${account} OR ${onBreachListSql})
         ${personalDomainFilterStats}
         AND (EXISTS (
           SELECT 1 FROM messages m
           WHERE m.vendor_id = vendors.id ${before}
           AND (m.type IS NULL OR m.type != 'personal')
           LIMIT 1
         ) OR ${actionedStats})
         AND (EXISTS (
           SELECT 1 FROM messages m
           WHERE m.vendor_id = vendors.id ${before}
           AND NOT EXISTS (
             SELECT 1 FROM whitelist w
             WHERE (w.value LIKE '%@%' AND m.sender_email = w.value)
                OR (w.value NOT LIKE '%@%' AND (
                      m.sender_email LIKE '%@' || w.value
                   OR m.sender_email LIKE '%.' || w.value
                ))
           )
         ) OR ${actionedStats})`;
}

export function getFootprintStats(d: Database.Database, end?: number, since?: number) {
  const before = end === undefined ? "" : "AND m.date <= @end";
  const bounds = end === undefined && since === undefined ? [] : [{ end, since }];
  // Count first evidence among the same vendors eligible for the lifetime totals.
  const firstSeen = (condition: string, vendor: string) => since === undefined ? "0" :
    `COUNT(CASE WHEN (SELECT MIN(m.date) FROM messages m
       WHERE m.vendor_id = ${vendor}.id ${before} AND ${condition}) >= @since THEN 1 END)`;
  const onBreachListSql = !getBreachLookup(d) ? "0" : before ? "has_breach(vendors.root_domain, @end)" : ON_BREACH_LIST_SQL;
  const accounts = d.prepare(
      `SELECT COUNT(*) as c,
          ${firstSeen(`m.type IN (${ACCOUNT_TYPES_SQL})`, "vendors")} AS recent
       FROM vendors
       WHERE ${accountFilter(onBreachListSql, before)}`
    )
    .get(...PERSONAL_DOMAINS, ...bounds) as { c: number; recent: number };
  const lists = d.prepare(
      `SELECT COUNT(*) as c,
          ${firstSeen(actionableListMailSql("m"), "v")} AS recent
       FROM vendors v
       WHERE v.has_marketing = 1
       AND EXISTS (
         SELECT 1 FROM messages m
         WHERE m.vendor_id = v.id ${before}
           AND ${actionableListMailSql("m")}
           AND (m.status IS NULL OR m.status != 'unsubscribed')
           AND NOT EXISTS (
             SELECT 1 FROM whitelist w
             WHERE (w.value LIKE '%@%' AND m.sender_email = w.value)
                OR (w.value NOT LIKE '%@%' AND (
                      m.sender_email LIKE '%@' || w.value
                   OR m.sender_email LIKE '%.' || w.value
                ))
           )
       )`
    )
    .get(...bounds) as { c: number; recent: number };

  return {
    uniqueVendors: accounts.c,
    mailingListCount: lists.c,
    newAccounts: accounts.recent,
    newLists: lists.recent,
  };
}

export function getDashboardStats(d: Database.Database = getDb()): DashboardStats {
  const totalMessages = (
    d.prepare("SELECT COUNT(*) as c FROM messages").get() as { c: number }
  ).c;
  const breachesAttached = !!getBreachLookup(d);
  const onBreachListSql = breachesAttached ? ON_BREACH_LIST_SQL : "0";
  const { uniqueVendors, mailingListCount } = getFootprintStats(d);

  const breachedCount = breachesAttached
    ? (
        d
          .prepare(
            `SELECT COUNT(*) as c FROM vendors
             WHERE ${onBreachListSql}
             AND (status IS NULL OR status != 'reviewed')`
          )
          .get() as { c: number }
      ).c
    : 0;

  const mailingListsActioned = (
    d
      .prepare(
        `SELECT COUNT(DISTINCT al.vendor_id) as c
         FROM action_log al
         JOIN vendors v ON al.vendor_id = v.id
         WHERE v.has_marketing = 1
           AND al.action_type IN ('unsubscribed', 'trashed', 'spam_reported')`
      )
      .get() as { c: number }
  ).c;

  const activeSubscriptions = (
    d
      .prepare(
       `SELECT COUNT(DISTINCT m.vendor_id) as c
         FROM messages m
         WHERE ${actionableListMailSql("m")}
           AND m.date > (CAST(strftime('%s','now') AS INTEGER) * 1000 - 63115200000) -- 2 * 365.25 days in ms
           AND (m.status IS NULL OR m.status != 'unsubscribed')
           AND NOT EXISTS (
             SELECT 1 FROM action_log al
             WHERE al.vendor_id = m.vendor_id
               AND al.action_type = 'unsubscribed'
           )
           AND NOT EXISTS (
             SELECT 1 FROM whitelist w
             WHERE (w.value LIKE '%@%' AND m.sender_email = w.value)
                OR (w.value NOT LIKE '%@%' AND (
                      m.sender_email LIKE '%@' || w.value
                   OR m.sender_email LIKE '%.' || w.value
                ))
           )`
      )
      .get() as { c: number }
  ).c;

  const reviewedVendors = (
    d.prepare("SELECT COUNT(*) as c FROM vendors WHERE status = 'reviewed'").get() as { c: number }
  ).c;

  const highRiskUnreviewed = (
    d
      .prepare(
        `SELECT COUNT(*) as c FROM vendors
         WHERE (${COMPUTED_RISK_CASE}) = 'high'
           AND ${accountFilter(onBreachListSql)}`
      )
      .get(...PERSONAL_DOMAINS) as { c: number }
  ).c;

  return {
    totalMessages, uniqueVendors, mailingListCount, breachedCount,
    mailingListsActioned, activeSubscriptions,
    reviewedVendors, highRiskUnreviewed,
  };
}

export function getImpactStats(d: Database.Database = getDb(), range?: [number, number]): ImpactStats {
  const row = d.prepare(
    `SELECT
      SUM(CASE WHEN action_type = 'unsubscribed' THEN 1 ELSE 0 END) as lists_unsubscribed,
      COALESCE(SUM(CASE WHEN action_type IN ('trashed', 'spam_reported') THEN message_count ELSE 0 END), 0) as emails_deleted
     FROM action_log ${range ? "WHERE actioned_at BETWEEN ? AND ?" : ""}`
  ).get(...(range ?? [])) as { lists_unsubscribed: number | null; emails_deleted: number | null };
  return {
    listsUnsubscribed: row.lists_unsubscribed ?? 0,
    emailsDeleted: row.emails_deleted ?? 0,
    dataReclaimedBytes: 0,
  };
}

export function getRiskCounts(): RiskCounts {
  const d = getDb();
  const rows = d.prepare(
    `SELECT ${COMPUTED_RISK_CASE} AS computed_risk, COUNT(*) as count
     FROM vendors
     GROUP BY computed_risk`
  ).all() as Array<{ computed_risk: string; count: number }>;
  const counts: RiskCounts = { high: 0, medium: 0, low: 0 };
  for (const row of rows) {
    if (row.computed_risk === "high") counts.high = row.count;
    else if (row.computed_risk === "medium") counts.medium = row.count;
    else if (row.computed_risk === "low") counts.low = row.count;
  }
  return counts;
}

export function getActivityLog(limit: number, offset: number): { entries: ActivityEntry[]; total: number } {
  const d = getDb();
  const { clause, params } = caseActivityFilter();
  const total = (
    d.prepare(`SELECT COUNT(*) as c FROM action_log a WHERE ${clause}`).get(
      ...params,
    ) as { c: number }
  ).c;
  const rows = d.prepare(
    `SELECT a.id, a.vendor_id,
            COALESCE(NULLIF(v.name, ''), v.root_domain, 'Unknown') as vendor_name,
            v.root_domain as vendor_domain,
            v.company_slug as vendor_slug, a.action_type, a.message_count, a.size_bytes, a.actioned_at, a.case_id,
            c.request_type as case_request_type, c.outcome as case_outcome
     FROM action_log a
     JOIN vendors v ON v.id = a.vendor_id
     LEFT JOIN gdpr_cases c ON c.id = a.case_id
     WHERE ${clause}
     ORDER BY a.actioned_at DESC
     LIMIT ? OFFSET ?`,
  ).all(...params, limit, offset) as Array<{
    id: number; vendor_id: number; vendor_name: string;
    vendor_domain: string | null; vendor_slug: string | null;
    action_type: string; message_count: number; size_bytes: number; actioned_at: number;
    case_id: number | null; case_request_type: string | null; case_outcome: string | null;
  }>;
  return {
    total,
    entries: rows.map((r) => ({
      id: r.id,
      vendorId: r.vendor_id,
      vendorName: r.vendor_name,
      vendorDomain: r.vendor_domain ?? undefined,
      vendorSlug: r.vendor_slug ?? undefined,
      actionType: r.action_type as ActionType,
      messageCount: r.message_count,
      sizeBytes: r.size_bytes,
      actionedAt: r.actioned_at,
      ...mapCaseActivityFields(r),
    })),
  };
}

interface DailyCountRow {
  day: string;
  count: number;
}

export function getDashboardTrend(windowDays: number): ChartTrend {
  const d = getDb();
  const safeDays = Math.min(365, Math.max(1, Math.floor(windowDays)));

  const endDayStart = utcMidnightMs(Date.now());
  const dayMs = 24 * 60 * 60 * 1000;
  const startDayStart = endDayStart - (safeDays - 1) * dayMs;
  const endMs = endDayStart + dayMs - 1;

  const rows = d
    .prepare(
      `
      WITH RECURSIVE days(d) AS (
        SELECT date(? / 1000, 'unixepoch')
        UNION ALL
        SELECT date(d, '+1 day') FROM days WHERE d < date(? / 1000, 'unixepoch')
      )
      SELECT
        days.d as day,
        COALESCE(c.cnt, 0) as count
      FROM days
      LEFT JOIN (
        SELECT date(date / 1000, 'unixepoch') as day, COUNT(*) as cnt
        FROM messages
        WHERE date BETWEEN ? AND ?
        GROUP BY day
      ) c ON c.day = days.d
      ORDER BY days.d ASC
    `
    )
    .all(startDayStart, endDayStart, startDayStart, endMs) as DailyCountRow[];

  const startedUsingAtRaw = getSetting("registeredAt");
  const startedUsingAt =
    (startedUsingAtRaw ? parseInt(startedUsingAtRaw, 10) : 0) || undefined;

  const startDay = toUtcDayString(startDayStart);
  const endDay = toUtcDayString(endDayStart);
  const seriesRows =
    rows.length > 0
      ? rows
      : [
          { day: startDay, count: 0 },
          { day: endDay, count: 0 },
        ];

  const labels = seriesRows.map((r) => r.day);
  const values = seriesRows.map((r) => r.count);

  const markers =
    startedUsingAt && labels.length > 0
      ? (() => {
          const startedDay = toUtcDayString(startedUsingAt);

          let point = labels.findIndex((d) => d === startedDay);
          if (point === -1) {
            point = labels.findIndex((d) => d > startedDay);
            if (point === -1) point = labels.length - 1;
          }
          if (point < 0) point = 0;
          if (point >= labels.length) point = labels.length - 1;

          return [{ key: "Started using Paperweight", point }];
        })()
      : undefined;

  return {
    labels,
    series: [{ key: "emailCount", values }],
    markers: markers ?? [],
  };
}
