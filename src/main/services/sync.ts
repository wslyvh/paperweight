import { getDb } from "../db";
import type Database from "better-sqlite3";
import {
  findOrCreateVendor,
  getVendorDomain,
  updateVendorStats,
  updateVendorFlags,
  recomputeAllVendorFlags,
  matchVendorCompanies,
  enrichVendorCategories,
} from "./vendors";
import {
  insertMessageVendor,
  deleteMessagesByIds,
  getVendorIdsByMessageIds,
  reapplyUnsubscribedFromActionLog,
} from "./messages";
import {
  getKnownPiiValues,
  persistFindings,
  runReclassifyPass,
} from "./analysis";
import {
  getSetting,
  saveSetting,
} from "./settings";
import { recordDeliveryFailure, syncCaseRepliesForVendors } from "./cases";
import { loadCredentials } from "../credentials";
import { getProvider } from "../providers/ProviderFactory";
import { friendlyConnectionError } from "../providers/utils";
import { PERSONAL_DOMAINS } from "@paperweight/analysis/contracts";
import { getRootDomain } from "@shared/utils";
import type { SyncStatus } from "@shared/types";
import { QUICK_SYNC_DAYS } from "@shared/types";
import { syncLog } from "../utils/log";
import type { EmailMessage, EmailProvider } from "../providers/types";
import {
  addReceivedProfileEmails,
  seedProfileEmailsFromCurrentAccount,
} from "./profileSeed";

// --- Config ---

// Limits historical sync depth for development (e.g. HISTORICAL_SYNC_DAYS=180).
// Absent in production = full mailbox sync back to HISTORICAL_FLOOR_DATE.
const HISTORICAL_SYNC_DAYS = process.env.HISTORICAL_SYNC_DAYS
  ? parseInt(process.env.HISTORICAL_SYNC_DAYS, 10)
  : undefined;

const HISTORICAL_CHUNK_DAYS = 90;
// Isolated gaps are normal, but four empty windows (~360 days) are enough
// evidence that the account predates no more mail. The 1995 floor remains only
// an absolute fallback.
const HISTORICAL_EMPTY_CHUNK_LIMIT = 4;

// Incremental date-range adds re-query a small window before last_sync_at so a message
// arriving around the previous sync boundary isn't missed. Re-visited ids merge through
// insertMessageVendor's upsert, which keeps user state and takes the fuller capture.
const INCREMENTAL_OVERLAP_MS = 60 * 60 * 1000; // 1 hour

// Absolute production fallback: covers consumer email back to Hotmail/early
// IMAP. Normal walks stop after HISTORICAL_EMPTY_CHUNK_LIMIT empty chunks.
const HISTORICAL_FLOOR_DATE = new Date("1995-01-01");

// --- Sync state ---

interface SyncStateRow {
  last_sync_at: number | null;
  next_page_token: string | null;
  page_since: number | null;
  quick_sync_done_at: number | null;
  historical_cursor: number | null;
  historical_done: number;
  sync_checkpoint: string | null;
}

interface SyncStateUpdate {
  last_sync_at?: number | null;
  next_page_token?: string | null;
  page_since?: number | null;
  quick_sync_done_at?: number | null;
  historical_cursor?: number | null;
  historical_done?: 0 | 1;
  sync_checkpoint?: string | null;
}

export function getSyncState(d: Database.Database = getDb()) {
  const row = d
    .prepare(
      "SELECT last_sync_at, next_page_token, page_since, quick_sync_done_at, historical_cursor, historical_done, sync_checkpoint FROM sync_state WHERE id = 1",
    )
    .get() as SyncStateRow;

  return {
    last_sync_at: row.last_sync_at ?? undefined,
    next_page_token: row.next_page_token ?? undefined,
    page_since: row.page_since ?? undefined,
    quick_sync_done_at: row.quick_sync_done_at ?? undefined,
    historical_cursor: row.historical_cursor ?? undefined,
    historical_done: row.historical_done === 1,
    sync_checkpoint: row.sync_checkpoint ?? undefined,
  };
}

function updateSyncState(update: SyncStateUpdate): void {
  const d = getDb();
  // Build SET clause from only the provided keys (named params)
  const keys = Object.keys(update).filter(
    (k) => (update as Record<string, unknown>)[k] !== undefined,
  );
  if (keys.length === 0) return;
  const setClause = keys.map((k) => `${k} = @${k}`).join(", ");
  d.prepare(`UPDATE sync_state SET ${setClause} WHERE id = 1`).run(update);
}

export function clearSyncData(): void {
  getDb().exec(`
    DELETE FROM messages;
    UPDATE sync_state SET
      last_sync_at = NULL,
      next_page_token = NULL,
      page_since = NULL,
      quick_sync_done_at = NULL,
      historical_cursor = NULL,
      historical_done = 0,
      sync_checkpoint = NULL
    WHERE id = 1;
  `);
}

// --- Batch processing ---

function processMessagesBatch(messages: EmailMessage[]): void {
  if (messages.length === 0) return;

  const accountEmail = getSetting("accountEmail")?.toLowerCase();
  const vendorIds = new Set<number>();
  const receivedAddresses = new Set<string>();
  const storeAnalyzedMessage = getDb().transaction(
    (msg: EmailMessage, vendorId: number) => {
      const changed = insertMessageVendor(msg, vendorId);
      if (changed && msg.analysis.text.length > 0) {
        persistFindings(msg.id, msg.analysis.findings);
      }
    },
  );

  for (const msg of messages) {
    if (msg.deliveryFailure) recordDeliveryFailure(msg.deliveryFailure, msg.id);
    if (accountEmail && msg.senderEmail.toLowerCase() === accountEmail)
      continue;

    const domain = msg.senderEmail.split("@")[1];
    if (!domain) continue;

    if (
      PERSONAL_DOMAINS.includes(domain) ||
      PERSONAL_DOMAINS.includes(getRootDomain(domain))
    )
      continue;

    const vendorDomain = getVendorDomain(msg.senderEmail);
    if (!vendorDomain) continue;
    const vendorId = findOrCreateVendor(vendorDomain);
    vendorIds.add(vendorId);

    // The engine already ran once, where the provider parsed this message: type
    // and unsubscribe go in with the row, findings atomically beside it (the FK
    // needs the row to exist). An identical overlap fetch is a no-op. Only a
    // message that actually carried a body gets its analysis_version stamped —
    // leaving it NULL on a body-less row lets a later full fetch be analyzed.
    storeAnalyzedMessage(msg, vendorId);
    if (msg.analysis.receivedAddress) {
      receivedAddresses.add(msg.analysis.receivedAddress);
    }
  }

  // Addresses this batch proved the user receives on. Collected per batch rather
  // than per message so one alias seen fifty times is one insert attempt.
  // getKnownPiiValues() is read once before the sync starts, so anything learned
  // here reaches detection on the next run, not this one.
  if (receivedAddresses.size > 0) {
    addReceivedProfileEmails(getDb(), "global.profile_emails", receivedAddresses);
  }

  for (const vid of vendorIds) {
    updateVendorStats(vid);
    updateVendorFlags(vid);
  }

  // Record any newly-arrived thread-matched replies against open GDPR cases so
  // the Dashboard/Cases nudges reflect them without needing the detail view.
  syncCaseRepliesForVendors([...vendorIds]);
}

// --- Sync orchestration ---

interface SyncProgress {
  startedAt: number;
  processed: number;
}

let currentStatus: SyncStatus = {
  running: false,
  progress: 0,
  total: 0,
  message: "",
};

// Progress emitter — injected by the caller context.
// Worker thread sets this to parentPort.postMessage; main thread sets it to BrowserWindow relay.
// Default is a no-op (safe if not set).
type ProgressEmitter = (status: SyncStatus) => void;
let _progressEmitter: ProgressEmitter = () => {};

export function setProgressEmitter(fn: ProgressEmitter): void {
  _progressEmitter = fn;
}

function emitProgress(partial: Omit<SyncStatus, "lastSyncAt">) {
  currentStatus = { ...partial, lastSyncAt: currentStatus.lastSyncAt };
  _progressEmitter(currentStatus);
}

// --- Removal pass ---
// Adds always come from the date-range listMessages() path. This pass applies *removals*
// (deletions / moves out of the tracked folder) reported by a provider's delta layer
// (Gmail History API, Microsoft inbox delta). The cursor is stored in
// sync_state.sync_checkpoint. On expiry the cursor is re-baselined and that gap's removals
// are skipped (graceful). Providers without listRemovals (IMAP) are a no-op.

async function runRemovalPass(provider: EmailProvider): Promise<void> {
  if (!provider.listRemovals || !provider.getRemovalCursor) return;

  const cursor = getSyncState().sync_checkpoint;

  // First time: establish a baseline so the next sync reports removals since now.
  if (!cursor) {
    const baseline = await provider.getRemovalCursor();
    if (baseline) updateSyncState({ sync_checkpoint: baseline });
    return;
  }

  const result = await provider.listRemovals(cursor);
  if (!result) {
    // Cursor expired → re-baseline; removals during the gap are not tracked.
    const baseline = await provider.getRemovalCursor();
    updateSyncState({ sync_checkpoint: baseline ?? null });
    syncLog.info("Removal cursor expired, re-baselined (gap removals skipped)");
    return;
  }

  if (result.removedIds.length > 0) {
    syncLog.info(`Removal pass: ${result.removedIds.length} removed`);
    const affectedVendorIds = getVendorIdsByMessageIds(result.removedIds);
    deleteMessagesByIds(result.removedIds);
    for (const vid of affectedVendorIds) {
      updateVendorStats(vid);
      updateVendorFlags(vid);
    }
  }

  updateSyncState({ sync_checkpoint: result.nextCursor });
}

// --- Re-derivation after the all-mail migration ---
// The IMAP all-mail switch clears messages (UIDs change namespace), but vendors and
// action_log survive. Once the re-sync has repopulated messages, re-apply per-message
// "unsubscribed" status from the action_log. Runs while the flag is set (idempotent);
// cleared once backfill is complete (historical sync for every account).
const REAPPLY_UNSUB_FLAG = "migration:reapply-unsub";

function maybeReapplyUnsubscribed(): void {
  reapplyUnsubscribedFromActionLog();
  if (getSetting(REAPPLY_UNSUB_FLAG) !== "1") return;
  const syncState = getSyncState();
  if (syncState.historical_done) saveSetting(REAPPLY_UNSUB_FLAG, "0");
}

// --- Incremental sync ---
// First run: fetches the recent window before walking the full history.
// Subsequent runs: date-based since last_sync_at (minus a small overlap). Removals are
// applied separately by runRemovalPass().

async function runIncrementalSync(
  provider: EmailProvider,
  syncProgress: SyncProgress,
): Promise<void> {
  const syncState = getSyncState();

  const isFirstRun = !syncState.quick_sync_done_at;

  // Keep the first window short so recent results appear quickly.
  // Subsequent runs use last_sync_at (minus a small overlap) so the window size only
  // matters on first run.
  const syncDays = QUICK_SYNC_DAYS;
  const since = syncState.next_page_token && syncState.page_since
    ? new Date(syncState.page_since)
    : syncState.last_sync_at
      ? new Date(syncState.last_sync_at - INCREMENTAL_OVERLAP_MS)
      : new Date(Date.now() - syncDays * 86_400_000);
  const periodEnd = syncProgress.startedAt;

  syncLog.info(
    `Incremental sync: since ${since.toISOString()} (${isFirstRun ? "first run" : "incremental"})`,
  );

  let pageToken = syncState.next_page_token;
  let totalFetched = 0;
  let pageNum = 0;

  emitProgress({
    running: true,
    progress: syncProgress.processed,
    total: 0,
    message: "Fetching messages...",
    phase: "incremental",
    startedAt: syncProgress.startedAt,
    periodStart: since.getTime(),
    periodEnd,
  });

  // eslint-disable-next-line no-constant-condition
  while (true) {
    pageNum++;
    syncLog.info(`Incremental page ${pageNum}: fetching...`);

    const result = await provider.listMessages(
      since,
      undefined,
      pageToken,
      (fetched) => {
        emitProgress({
          running: true,
          progress: syncProgress.processed + fetched,
          total: 0,
          message: "Fetching messages...",
          phase: "incremental",
          startedAt: syncProgress.startedAt,
          periodStart: since.getTime(),
          periodEnd,
        });
      },
    );

    syncLog.info(
      `Incremental page ${pageNum}: ${result.messages.length} messages`,
    );

    if (result.messages.length > 0) {
      processMessagesBatch(result.messages);
      totalFetched += result.messages.length;
      syncProgress.processed += result.messages.length;

      emitProgress({
        running: true,
        progress: syncProgress.processed,
        total: 0,
        message: "Updating vendor data...",
        phase: "incremental",
        startedAt: syncProgress.startedAt,
        periodStart: since.getTime(),
        periodEnd,
      });
    }

    if (result.nextPageToken) {
      pageToken = result.nextPageToken;
      // Save the page token with the since bound used for this query. Do not
      // advance last_sync_at until the query finishes — that watermark is the
      // next run's since, and changing it mid-pagination skips remaining mail.
      updateSyncState({ next_page_token: pageToken, page_since: since.getTime() });
    } else {
      break;
    }
  }

  recomputeAllVendorFlags();

  const now = Date.now();
  const stateUpdate: SyncStateUpdate = {
    last_sync_at: now,
    next_page_token: null,
    page_since: null,
  };

  if (isFirstRun) {
    // Set historical cursor to the since date — historical sync walks backward from here
    stateUpdate.quick_sync_done_at = now;
    stateUpdate.historical_cursor = since.getTime();
    syncLog.info(
      `First incremental complete. Historical cursor initialised to ${since.toISOString()}`,
    );
  }

  updateSyncState(stateUpdate);
  currentStatus.lastSyncAt = now;

  syncLog.info(
    `Incremental sync complete: ${totalFetched} messages, ${pageNum} pages`,
  );
}

// --- Historical sync ---
// Walks backward in HISTORICAL_CHUNK_DAYS chunks from historical_cursor.
// Returns { hasMore, count } — count is messages processed in this chunk.

async function runHistoricalChunk(
  provider: EmailProvider,
  syncProgress: SyncProgress,
): Promise<{ hasMore: boolean; count: number }> {
  const syncState = getSyncState();

  if (syncState.historical_done) return { hasMore: false, count: 0 };
  if (syncState.historical_cursor === undefined)
    return { hasMore: false, count: 0 };

  const chunkMs = HISTORICAL_CHUNK_DAYS * 86_400_000;
  const cursor = syncState.historical_cursor;
  const until = new Date(cursor);
  let since = new Date(cursor - chunkMs);
  let isLastChunk = false;

  // Determine floor: dev limit via env var, otherwise the 1995 fallback.
  const floorDate = HISTORICAL_SYNC_DAYS
    ? new Date(Date.now() - HISTORICAL_SYNC_DAYS * 86_400_000)
    : HISTORICAL_FLOOR_DATE;

  if (since <= floorDate) {
    since = floorDate;
    isLastChunk = true;
  }

  syncLog.debug(
    `Historical chunk: ${since.toISOString().slice(0, 10)} → ${until.toISOString().slice(0, 10)}`,
  );
  const chunkStart = Date.now();

  emitProgress({
    running: true,
    progress: syncProgress.processed,
    total: 0,
    message: "Syncing history",
    phase: "historical",
    startedAt: syncProgress.startedAt,
    periodStart: since.getTime(),
    periodEnd: until.getTime(),
    historicalCursor: since.getTime(),
  });

  // Paginate through all messages in this date-range chunk.
  let pageToken: string | undefined;
  let totalFetched = 0;

  while (true) {
    const result = await provider.listMessages(
      since,
      until,
      pageToken,
      (fetched) => {
        emitProgress({
          running: true,
          progress: syncProgress.processed + fetched,
          total: 0,
          message: "Syncing history",
          phase: "historical",
          startedAt: syncProgress.startedAt,
          periodStart: since.getTime(),
          periodEnd: until.getTime(),
          historicalCursor: since.getTime(),
        });
      },
    );

    if (result.messages.length > 0) {
      processMessagesBatch(result.messages);
      totalFetched += result.messages.length;
      syncProgress.processed += result.messages.length;
    }

    if (result.nextPageToken) {
      pageToken = result.nextPageToken;
    } else {
      break;
    }
  }

  // Counts and elapsed time only — never a subject, sender or body. This is the
  // number that tells us whether the walk is fetch-bound or engine-bound.
  const chunkSeconds = ((Date.now() - chunkStart) / 1000).toFixed(0);
  syncLog.info(
    `Historical chunk ${since.toISOString().slice(0, 10)} → ${until.toISOString().slice(0, 10)}` +
      ` — ${totalFetched} messages in ${chunkSeconds}s`,
  );

  // Always advance through this chunk, including an empty one. The caller
  // stops after a bounded consecutive-empty streak; the floor is the absolute
  // fallback for accounts whose history remains populated throughout.
  if (isLastChunk) {
    recomputeAllVendorFlags();
    updateSyncState({ historical_cursor: since.getTime(), historical_done: 1 });
    return { hasMore: false, count: totalFetched };
  }

  updateSyncState({ historical_cursor: since.getTime() });
  return { hasMore: true, count: totalFetched };
}

// --- Main entry point ---

export async function runSync(): Promise<void> {
  if (currentStatus.running) {
    syncLog.warn("Sync skipped (already running)");
    return;
  }

  const creds = await loadCredentials();
  if (!creds) return;

  const knownValues = getKnownPiiValues();
  const provider = await getProvider(
    knownValues.length > 0 ? { knownValues } : undefined,
  );

  const startTime = Date.now();
  const syncProgress: SyncProgress = { startedAt: startTime, processed: 0 };

  emitProgress({
    running: true,
    progress: 0,
    total: 0,
    message: "Connecting...",
    phase: "incremental",
    startedAt: startTime,
  });

  try {
    // Phase 0: convert a pre-switch database to the engine's vocabulary. Local
    // data only, so it runs before we connect — an offline launch still gets a
    // converged dataset, and no freshly-synced row exists yet for it to
    // re-derive down to a header-only verdict. A no-op after the first run.
    let reclassified = 0;
    await runReclassifyPass((done) => {
      reclassified = done;
      emitProgress({
        running: true,
        progress: syncProgress.processed + done,
        total: 0,
        message: "Updating your mail",
        phase: "incremental",
        startedAt: startTime,
      });
    });
    syncProgress.processed += reclassified;

    const connection = await provider.connect();
    syncLog.info(`Provider connected (${connection.type})`);

    // Recent messages first, then full history for every account.
    await runIncrementalSync(provider, syncProgress);

    // Phase 1.5: Apply removals (deletions / moves out of the tracked folder) for
    // providers with a delta layer (Gmail, Microsoft). No-op for IMAP.
    await runRemovalPass(provider);

    // Phase 2: Historical sync (all users). Full fetch, same as
    // incremental — bodies and findings land for history too. Isolated empty
    // chunks are crossed; four consecutive empty chunks finish the walk.
    const historicalState = getSyncState();
    if (
      !historicalState.historical_done &&
      historicalState.historical_cursor !== undefined
    ) {
      syncLog.info("Starting historical sync");
      let hasMore = true;
      let historicalMessages = 0;
      let historicalChunks = 0;
      let emptyChunks = 0;
      while (hasMore) {
        const result = await runHistoricalChunk(provider, syncProgress);
        hasMore = result.hasMore;
        historicalMessages += result.count;
        historicalChunks++;
        emptyChunks = result.count === 0 ? emptyChunks + 1 : 0;
        if (hasMore && emptyChunks >= HISTORICAL_EMPTY_CHUNK_LIMIT) {
          recomputeAllVendorFlags();
          updateSyncState({ historical_done: 1 });
          syncLog.info(
            `Historical sync: no messages in ${HISTORICAL_EMPTY_CHUNK_LIMIT} consecutive chunks, stopping early`,
          );
          break;
        }
      }
      syncLog.info(
        `Historical sync complete: ${historicalMessages} messages in ${historicalChunks} chunks`,
      );
    }

    // Catalogue enrichment is global, static work. Run it once after both sync
    // phases; the transaction exposes either the old or the fully derived
    // category set and only writes rows whose result changed.
    recomputeAllVendorFlags();
    matchVendorCompanies();
    enrichVendorCategories();

    // Re-derive "unsubscribed" message status after an all-mail migration re-sync.
    maybeReapplyUnsubscribed();
    seedProfileEmailsFromCurrentAccount(getDb());

    await provider.disconnect();

    const syncState = getSyncState();
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    const d = getDb();
    const { msgCount } = d
      .prepare("SELECT COUNT(*) as msgCount FROM messages")
      .get() as { msgCount: number };
    const { vendorCount } = d
      .prepare("SELECT COUNT(*) as vendorCount FROM vendors")
      .get() as { vendorCount: number };
    syncLog.info(
      `Sync completed (${duration}s) — ${msgCount.toLocaleString()} messages, ${vendorCount.toLocaleString()} vendors`,
    );
    currentStatus.lastSyncAt = Date.now();
    emitProgress({
      running: false,
      progress: 0,
      total: 0,
      message: "Sync complete",
      historicalDone: syncState.historical_done,
    });
  } catch (err) {
    syncLog.error("Sync failed:", friendlyConnectionError(err));

    emitProgress({
      running: false,
      progress: 0,
      total: 0,
      message: "Sync failed",
      error: friendlyConnectionError(err),
    });

    try {
      await provider.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
}
