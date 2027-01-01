import { companyKey } from "../../shared/companyKey";
import { VENDOR_SORT_OPTIONS, vendorSort } from "../utils/vendorSort";
import BulkActionBar from "../components/BulkActionBar";
import { useActionAccess } from "../context/LicenseContext";
import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router";
import type { Vendor, VendorQuery, UnsubscribeEntry } from "@shared/types";
import { MARKETING_ACTION_TYPES } from "@shared/types";
import { formatRelativeDate } from "@shared/formatting";
import { selectUnsubscribe } from "@shared/unsubscribe";
import { isVendorDomain } from "@shared/vendorDomain";
import UnsubscribeModal from "../components/UnsubscribeModal";
import { ArrowUpDown, BadgeCheck, BellOff, ChevronLeft, ChevronRight, Flag, SlidersHorizontal, Trash2 } from "lucide-react";
import ActionModal from "../components/ActionModal";
import PlainTextMessageModal from "../components/PlainTextMessageModal";
import { viewedMailboxEmail } from "../hooks/useAccounts";

// ---------- types ----------

type ModalKind = "whitelist" | "unsubscribe" | "spam" | "trash";

interface ModalState {
  kind: ModalKind;
  vendor: Vendor;
  // whitelist
  senderEmail?: string;
  whitelistTarget: "domain" | "email";
  // unsubscribe
  methods?: UnsubscribeEntry[];
}

type BatchPhase = "confirm" | "progress" | "results";
type BatchKind = "unsubscribe" | "spam" | "trash";

interface BatchState {
  mailbox: string;
  phase: BatchPhase;
  kind: BatchKind;
  ids: number[];
  targets?: (UnsubscribeEntry | undefined)[];
  trashAlso: boolean;
  current: number;
  total: number;
  succeeded: number[];
  failed: string[];
  partial: string[];
  error?: string;
}

// ---------- filter group ----------

interface FilterGroupProps {
  label: string;
  options: string[];
  labels: string[];
  value: string;
  onChange: (val: string) => void;
  colors?: string[];
}

function FilterGroup({ label, options, labels, value, onChange, colors }: FilterGroupProps) {
  return (
    <div>
      <div className="text-sm text-base-content/40 mb-1.5">{label}</div>
      <div className="flex gap-1 flex-wrap">
        {options.map((opt, i) => {
          const color = colors?.[i];
          const cls = color
            ? value === opt
              ? `badge-${color}`
              : `badge-soft badge-${color}`
            : value === opt
            ? "badge-neutral"
            : "badge-soft";
          return (
            <button
              key={opt}
              className={`badge badge-sm cursor-pointer ${cls}`}
              onClick={() => onChange(value === opt ? "" : opt)}
            >
              {labels[i]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- presets ----------

const MAIL_PRESETS = [
  { id: "whitelisted", label: "Whitelisted" },
  { id: "priorities",  label: "Priorities" },
  { id: "breached",    label: "Breached" },
] as const;

type MailPresetId = typeof MAIL_PRESETS[number]["id"];

// ---------- helpers ----------

const SORT_OPTIONS = [
  ...VENDOR_SORT_OPTIONS,
  { value: "root_domain", label: "Domain" },
];

const ROW_GRID =
  "grid grid-cols-[24px_20px_minmax(0,1fr)_auto_100px] items-center gap-4";

const BATCH_LABELS: Record<
  BatchKind,
  { title: string; progressVerb: string; successVerb: string }
> = {
  unsubscribe: {
    title: "Batch Unsubscribe",
    progressVerb: "Unsubscribing",
    successVerb: "unsubscribed",
  },
  spam: {
    title: "Report Spam",
    progressVerb: "Reporting spam",
    successVerb: "reported",
  },
  trash: {
    title: "Move to Trash",
    progressVerb: "Deleting",
    successVerb: "moved to trash",
  },
};

// ---------- component ----------

interface MailState {
  page: number;
  sortBy: string;
  search: string;
  volumeFilter: string;
  activityFilter: string;
  whitelistedFilter: boolean;
  priorityFilter: boolean;
  breachedFilter: boolean;
}

export default function Mail() {
  const allowAction = useActionAccess();
  const navigate = useNavigate();
  const location = useLocation();
  const locState = location.state as { preset?: MailPresetId; restore?: MailState } | null;
  const restore = locState?.restore;

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(restore?.page ?? 1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(restore?.search ?? "");
  const [sortBy, setSortBy] = useState(restore?.sortBy ?? "message_count");
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
  const [messagesCache, setMessagesCache] = useState<
    Map<number, Array<{ id: string; subject?: string; date: number }>>
  >(new Map());
  const [openMessageId, setOpenMessageId] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const [showSort, setShowSort] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [volumeFilter, setVolumeFilter] = useState(restore?.volumeFilter ?? "");
  const [activityFilter, setActivityFilter] = useState(restore?.activityFilter ?? "");
  const [whitelistedFilter, setWhitelistedFilter] = useState(restore?.whitelistedFilter ?? locState?.preset === "whitelisted");
  const [priorityFilter, setPriorityFilter] = useState(restore?.priorityFilter ?? locState?.preset === "priorities");
  const [breachedFilter, setBreachedFilter] = useState(restore?.breachedFilter ?? locState?.preset === "breached");

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [batch, setBatch] = useState<BatchState | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const removedIdsRef = useRef<Set<number>>(new Set());

  const limit = 25;

  // ---------- data fetching ----------

  const fetchVendors = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const query: VendorQuery = {
        page,
        limit,
        ...vendorSort(sortBy),
        search: search || undefined,
        filter: "lists",
        activity: activityFilter || undefined,
        volume: volumeFilter || undefined,
        activeSubscriptions: priorityFilter || undefined,
        onBreachList: breachedFilter || undefined,
        showWhitelisted: whitelistedFilter || undefined,
      };
      const data = await window.api.queryVendors(query);
      setVendors(data.vendors.filter((v) => !removedIdsRef.current.has(v.id)));
      setTotal(data.total);
      setLoading(false);
    },
    [page, sortBy, search, activityFilter, volumeFilter, priorityFilter, breachedFilter, whitelistedFilter],
  );

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);


  const eligibleVendors = vendors.filter((v) => v.has_rfc8058 || v.has_mailto_unsub);

  // ---------- toolbar ----------

  const handleSearchChange = (value: string) => {
    removedIdsRef.current = new Set();
    setSearch(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleClearAll = () => {
    removedIdsRef.current = new Set();
    setSearch("");
    setSortBy("message_count");
    setVolumeFilter("");
    setActivityFilter("");
    setWhitelistedFilter(false);
    setPriorityFilter(false);
    setBreachedFilter(false);
    setPage(1);
    setSelectedIds(new Set());
  };

  const hasAnyFilter = !!(search || sortBy !== "message_count" || volumeFilter || activityFilter || whitelistedFilter || priorityFilter || breachedFilter || page > 1);

  const handleSortChange = (value: string) => {
    removedIdsRef.current = new Set();
    setSortBy(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handlePageChange = (p: number) => {
    removedIdsRef.current = new Set();
    setPage(p);
    setSelectedIds(new Set());
  };

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (showSort && sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setShowSort(false);
      }
      if (showFilters && filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setShowFilters(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSort, showFilters]);

  // Keep history entry in sync so navigate(-1) restores filter state
  const pathname = location.pathname;
  useEffect(() => {
    navigate(pathname, {
      replace: true,
      state: { restore: { page, sortBy, search, volumeFilter, activityFilter, whitelistedFilter, priorityFilter, breachedFilter } satisfies MailState },
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, sortBy, search, volumeFilter, activityFilter, whitelistedFilter, priorityFilter, breachedFilter]);

  // ---------- row expand ----------

  const handleToggleExpand = async (vendor: Vendor): Promise<void> => {
    const id = vendor.id;
    const newExpanded = new Set(expandedRows);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
      if (!messagesCache.has(id)) {
        const messages = await window.api.getVendorMessages(id, 5);
        setMessagesCache((prev) => new Map(prev).set(id, messages));
      }
    }
    setExpandedRows(newExpanded);
  };

  // ---------- shared helpers ----------

  const removeVendor = (vendorId: number) => {
    removedIdsRef.current.add(vendorId);
    setVendors((prev) => prev.filter((v) => v.id !== vendorId));
    setTotal((t) => t - 1);
  };

  const closeModal = () => {
    if (!actionLoading) {
      setModal(null);
      setModalError(null);
    }
  };

  // ---------- action button handlers (open modals) ----------

  const handleWhitelistClick = async (
    e: React.MouseEvent,
    vendor: Vendor,
  ): Promise<void> => {
    e.stopPropagation();
    if (!allowAction("curate")) return;
    const methods = await window.api.getAllUnsubscribeMethods(vendor.id);
    const senderEmail = methods[0]?.senderEmail;
    setModal({
      kind: "whitelist",
      vendor,
      senderEmail,
      whitelistTarget: "domain",
    });
  };

  const handleUnsubscribeClick = async (
    e: React.MouseEvent,
    vendor: Vendor,
  ): Promise<void> => {
    e.stopPropagation();
    if (!allowAction("execute")) return;
    const methods = await window.api.getAllUnsubscribeMethods(vendor.id);
    setModal({
      kind: "unsubscribe",
      vendor,
      methods,
      whitelistTarget: "domain",
    });
  };

  const handleSpamClick = (e: React.MouseEvent, vendor: Vendor): void => {
    e.stopPropagation();
    if (!allowAction("execute")) return;
    setModal({ kind: "spam", vendor, whitelistTarget: "domain" });
  };

  const handleTrashClick = (e: React.MouseEvent, vendor: Vendor): void => {
    e.stopPropagation();
    if (!allowAction("execute")) return;
    setModal({ kind: "trash", vendor, whitelistTarget: "domain" });
  };

  // ---------- batch actions ----------

  const openBatch = async (kind: BatchKind) => {
    if (!allowAction("execute")) return;
    const mailbox = viewedMailboxEmail();
    if (!mailbox) return;
    const ids = eligibleVendors.filter(v => selectedIds.has(v.id)).map(v => v.id);
    const next: BatchState = {
      mailbox, ids, kind, phase: "confirm", trashAlso: false,
      current: 0, total: ids.length, succeeded: [], failed: [], partial: [],
    };
    if (kind === "unsubscribe") {
      try {
        next.targets = await window.api.prepareBulkUnsubscribe(ids, mailbox);
      } catch {
        setBatch({ ...next, phase: "results", error: "Could not prepare the batch. Check the mailbox and try again." });
        return;
      }
    }
    setBatch(next);
  };

  const runBatch = async () => {
    if (!allowAction("execute") || batch?.phase !== "confirm") return;
    const batchVendors = eligibleVendors.filter(v => selectedIds.has(v.id));
    const ids = batchVendors.map(v => v.id);
    if (!ids.length || ids.length !== selectedIds.size || ids.length !== batch.ids.length ||
        ids.some((id, i) => id !== batch.ids[i])) {
      setSelectedIds(new Set(ids));
      setBatch({ ...batch, phase: "results", error: "Selection changed. Review the selected companies and try again." });
      return;
    }
    setBatch({ ...batch, phase: "progress" });

    const results = await window.api.runBulkMail(
      batch.ids, batch.kind, batch.trashAlso, batch.mailbox, batch.targets,
      current => setBatch(prev => prev ? { ...prev, current } : prev),
    ).catch(() => []);
    const statuses = new Map(results.map(({ id, status }) => [id, status]));
    const succeeded: number[] = [];
    const failed: string[] = [];
    const partial: string[] = [];
    for (const vendor of batchVendors) {
      const status = statuses.get(vendor.id);
      if (status === "completed") {
        succeeded.push(vendor.id);
      } else {
        const name = vendor.name || vendor.root_domain || "Unknown";
        if (status === "unsubscribed_trash_failed") partial.push(`${name} (unsubscribed, trash failed)`);
        else failed.push(name);
      }
    }
    setBatch({ ...batch, phase: "results", succeeded, failed, partial,
      error: results.length ? undefined : "Could not complete the batch. Check the mailbox before retrying.",
    });
  };

  const closeBatch = () => {
    if (!batch || batch.phase !== "results") return;
    const { succeeded } = batch;
    succeeded.forEach((id) => removedIdsRef.current.add(id));
    setVendors((prev) => prev.filter((v) => !succeeded.includes(v.id)));
    setTotal((t) => t - succeeded.length);
    if (!batch.error) setSelectedIds(new Set());
    setBatch(null);
  };

  // ---------- modal confirmations ----------

  const handleWhitelistConfirm = async (): Promise<void> => {
    if (!allowAction("curate")) return;
    if (!modal || modal.kind !== "whitelist") return;
    const { vendor, whitelistTarget, senderEmail } = modal;
    const target =
      whitelistTarget === "email" && senderEmail
        ? senderEmail
        : vendor.root_domain;
    if (!target) return;
    setActionLoading(true);
    try {
      await window.api.addWhitelistEntry(target);
      setModal(null);
      removeVendor(vendor.id);
    } finally {
      setActionLoading(false);
    }
  };

  const handleSpamConfirm = async (): Promise<void> => {
    if (!allowAction("execute")) return;
    // Called from spam modal AND from unsubscribe "no methods" modal
    if (!modal || (modal.kind !== "spam" && modal.kind !== "unsubscribe"))
      return;
    const { vendor } = modal;
    setActionLoading(true);
    setModalError(null);
    try {
      const spamResult = await window.api.reportSpamVendor(vendor.id);
      if (!spamResult.success) {
        setModalError(spamResult.error ?? "Failed to report spam.");
        return;
      }
      setModal(null);
      setModalError(null);
      removeVendor(vendor.id);
    } finally {
      setActionLoading(false);
    }
  };

  const handleTrashConfirm = async (): Promise<void> => {
    if (!allowAction("execute")) return;
    if (!modal || modal.kind !== "trash") return;
    const { vendor } = modal;
    setActionLoading(true);
    setModalError(null);
    try {
      const result = await window.api.trashVendorMessages(vendor.id, [...MARKETING_ACTION_TYPES]);
      if (!result.success) {
        setModalError(result.error ?? "Failed to move emails to trash.");
        return;
      }
      setModal(null);
      setModalError(null);
      removeVendor(vendor.id);
    } finally {
      setActionLoading(false);
    }
  };

  // ---------- modal rendering ----------

  const renderModal = () => {
    // Batch modal (takes priority over per-row modals)
    if (batch) {
      const labels = BATCH_LABELS[batch.kind];

      if (batch.phase === "confirm") {
        return (
          <ActionModal
            isOpen
            title={labels.title}
            confirmLabel={
              batch.kind === "unsubscribe"
                ? `Unsubscribe ${batch.total} ${batch.total === 1 ? "company" : "companies"}`
                : batch.kind === "spam"
                  ? "Report spam"
                  : "Move to trash"
            }
            confirmVariant="primary"
            onConfirm={runBatch}
            onCancel={() => setBatch(null)}
          >
            {batch.kind === "unsubscribe" && (
              <>
                <p>
                  Paperweight will automatically send unsubscribe requests to{" "}
                  <strong>{batch.total}</strong>{" "}
                  {batch.total === 1 ? "company" : "companies"}.
                </p>
                <label className="flex items-center gap-2 cursor-pointer mt-1">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={batch.trashAlso}
                    onChange={(e) =>
                      setBatch((prev) =>
                        prev ? { ...prev, trashAlso: e.target.checked } : prev,
                      )
                    }
                  />
                  <span>Also move marketing emails to trash after unsubscribing</span>
                </label>
              </>
            )}
            {batch.kind === "spam" && (
              <p>
                Spam reporting works best for unsolicited mail. For lists you
                signed up for, unsubscribing is more effective and respectful.
              </p>
            )}
            {batch.kind === "trash" && (
              <p>
                These senders will continue emailing you. Consider unsubscribing
                first to stop receiving new emails.
              </p>
            )}
          </ActionModal>
        );
      }

      if (batch.phase === "progress") {
        return (
          <ActionModal
            isOpen
            title={labels.title}
            loading={true}
            onCancel={() => {}}
          >
            <p>
              {labels.progressVerb} {batch.current} / {batch.total}…
            </p>
          </ActionModal>
        );
      }

      // results
      return (
        <ActionModal
          isOpen
          title={labels.title}
          confirmLabel="Done"
          confirmVariant="primary"
          onConfirm={closeBatch}
          onCancel={closeBatch}
        >
          {batch.error ? <p role="alert">{batch.error}</p> : (
            <p>
              Done — {batch.succeeded.length} {labels.successVerb}
              {batch.partial.length > 0 && `, ${batch.partial.length} partial`}
              {batch.failed.length > 0 ? `, ${batch.failed.length} failed.` : "."}
            </p>
          )}
          {batch.partial.length > 0 && (
            <p className="text-base-content/60">Partial: {batch.partial.join(", ")}</p>
          )}
          {batch.failed.length > 0 && (
            <p className="text-base-content/60">
              Failed: {batch.failed.join(", ")}
            </p>
          )}
        </ActionModal>
      );
    }

    if (!modal) return null;

    const { kind, vendor } = modal;
    const name = vendor.name || vendor.root_domain || "Unknown";

    // ---- Whitelist ----
    if (kind === "whitelist") {
      const { senderEmail, whitelistTarget } = modal;
      return (
        <ActionModal
          isOpen
          title="Whitelist"
          confirmLabel="Whitelist"
          confirmVariant="primary"
          onConfirm={handleWhitelistConfirm}
          onCancel={closeModal}
          loading={actionLoading}
        >
          <p>
            Whitelisted senders won't appear in this list. Choose what to
            whitelist from <strong>{name}</strong>:
          </p>
          <div className="space-y-2 mt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="whitelist_target"
                className="radio radio-sm"
                checked={whitelistTarget === "domain"}
                onChange={() =>
                  setModal((prev) =>
                    prev ? { ...prev, whitelistTarget: "domain" } : prev,
                  )
                }
              />
              <span>
                Entire domain{" "}
                <span className="font-mono text-xs bg-base-300 px-1 rounded">
                  {vendor.root_domain}
                </span>
              </span>
            </label>
            {senderEmail && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="whitelist_target"
                  className="radio radio-sm"
                  checked={whitelistTarget === "email"}
                  onChange={() =>
                    setModal((prev) =>
                      prev ? { ...prev, whitelistTarget: "email" } : prev,
                    )
                  }
                />
                <span>
                  Specific sender{" "}
                  <span className="font-mono text-xs bg-base-300 px-1 rounded">
                    {senderEmail}
                  </span>
                </span>
              </label>
            )}
          </div>
        </ActionModal>
      );
    }

    // ---- Unsubscribe ----
    if (kind === "unsubscribe") {
      const methods = modal.methods ?? [];
      const best = selectUnsubscribe(methods);

      if (!best) {
        return (
          <ActionModal
            isOpen
            title="Unsubscribe"
            confirmLabel="Report as spam"
            confirmVariant="primary"
            onConfirm={handleSpamConfirm}
            onCancel={closeModal}
            loading={actionLoading}
          >
            <p>
              No unsubscribe link was found for <strong>{name}</strong>. You can
              report it as spam instead.
            </p>
            {modalError && <p className="text-error text-sm mt-2">{modalError}</p>}
          </ActionModal>
        );
      }

      return (
        <UnsubscribeModal
          vendorId={vendor.id}
          name={name}
          entry={best}
          alternatives={methods.filter(m => best.method === "rfc8058" ? m.method !== "rfc8058" : m.url !== best.url)}
          onClose={completed => {
            closeModal();
            if (completed) removeVendor(vendor.id);
          }}
        />
      );
    }

    // ---- Report Spam ----
    if (kind === "spam") {
      return (
        <ActionModal
          isOpen
          title="Report Spam"
          confirmLabel="Report spam"
          confirmVariant="primary"
          onConfirm={handleSpamConfirm}
          onCancel={closeModal}
          loading={actionLoading}
        >
          <p>
            Are you sure you want to report <strong>{name}</strong> as spam?
          </p>
          {modalError && <p className="text-error text-sm mt-2">{modalError}</p>}
        </ActionModal>
      );
    }

    // ---- Move to Trash ----
    if (kind === "trash") {
      return (
        <ActionModal
          isOpen
          title="Move to Trash"
          confirmLabel="Move to trash"
          confirmVariant="primary"
          onConfirm={handleTrashConfirm}
          onCancel={closeModal}
          loading={actionLoading}
        >
          <p>
            Are you sure you want to move all {vendor.message_count} emails from{" "}
            <strong>{name}</strong> to trash?
          </p>
          {modalError && <p className="text-error text-sm mt-2">{modalError}</p>}
        </ActionModal>
      );
    }

    return null;
  };

  // ---------- render ----------

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Mailing lists</h1>
        <p className="text-sm text-base-content/50 mt-1">Newsletters and promotional emails you can unsubscribe from. We unsubscribe automatically where possible, otherwise open the link for you.</p>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <input
          type="text"
          placeholder="Search..."
          className="input input-sm input-bordered w-48"
          value={search}
          onChange={(e) => handleSearchChange(e.target.value)}
        />
        <span className="text-sm text-base-content/60 shrink-0">
          {total.toLocaleString()} list{total !== 1 ? "s" : ""}
        </span>

        {hasAnyFilter && (
          <button className="badge badge-sm badge-ghost cursor-pointer" onClick={handleClearAll}>
            clear all
          </button>
        )}

        {/* Inline pagination */}
        <div className="flex items-center gap-1 ml-auto">
          <button
            className="btn btn-sm btn-ghost btn-circle"
            disabled={page === 1}
            onClick={() => handlePageChange(page - 1)}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm tabular-nums text-base-content/60 px-1">
            {page} / {totalPages}
          </span>
          <button
            className="btn btn-sm btn-ghost btn-circle"
            disabled={page >= totalPages}
            onClick={() => handlePageChange(page + 1)}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Sort dropdown */}
        <div className="relative" ref={sortRef}>
          <button aria-label="Sort" className="btn btn-sm btn-ghost btn-circle" onClick={() => setShowSort(s => !s)}>
            <ArrowUpDown className="w-4 h-4" />
          </button>
          {showSort && (
            <div className="absolute right-0 top-full z-20 bg-base-200 rounded-xl shadow-lg mt-1 py-1 min-w-36">
              {SORT_OPTIONS.map(o => (
                <button
                  key={o.value}
                  className={`w-full text-left px-3 py-1.5 text-sm hover:bg-base-300 transition-colors ${
                    sortBy === o.value ? "font-medium text-base-content" : "text-base-content/60"
                  }`}
                  onClick={() => { handleSortChange(o.value); setShowSort(false); }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Filter dropdown */}
        <div className="relative" ref={filterRef}>
          <button className="btn btn-sm btn-ghost btn-circle" onClick={() => setShowFilters(f => !f)}>
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          {showFilters && (
            <div className="absolute right-0 top-full z-20 bg-base-200 rounded-xl shadow-lg mt-1 p-4 min-w-64 space-y-3">
              <FilterGroup
                label="Volume"
                options={["oneoff", "low", "medium", "high"]}
                labels={["One-off (≤5)", "Low (≤25)", "Medium (≤100)", "High (100+)"]}
                value={volumeFilter}
                onChange={v => { setVolumeFilter(v); setPage(1); }}
              />
              <FilterGroup
                label="Activity"
                options={["active", "inactive", "stale"]}
                labels={["Active (<1y)", "1-2 years ago", "2+ years ago"]}
                colors={["secondary", "secondary", "secondary"]}
                value={activityFilter}
                onChange={v => { setActivityFilter(v); setPage(1); }}
              />
              <div className="pt-2 border-t border-base-content/10">
                <div className="text-sm text-base-content/40 mb-1.5">Breach</div>
                <button
                  className={`badge badge-sm cursor-pointer ${breachedFilter ? "badge-warning" : "badge-soft badge-warning"}`}
                  onClick={() => { setBreachedFilter(v => !v); setPriorityFilter(false); setWhitelistedFilter(false); setPage(1); }}
                >
                  ⚠️ On breach list
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2 — presets */}
      <div className="flex items-center gap-2">
        <button
          className={`badge badge-sm cursor-pointer gap-1 ${whitelistedFilter ? "badge-accent" : "badge-soft badge-accent"}`}
          onClick={() => { const next = !whitelistedFilter; setWhitelistedFilter(next); setPriorityFilter(false); setBreachedFilter(false); setPage(1); setSelectedIds(new Set()); }}
        >
          <BadgeCheck className="w-3 h-3" />
          Whitelisted
        </button>

        <div className="w-px h-3 bg-base-content/20" />

        {MAIL_PRESETS.filter(p => p.id !== "whitelisted").map(p => {
          const active = p.id === "priorities" ? priorityFilter : breachedFilter;
          return (
            <button
              key={p.id}
              className={`badge badge-sm cursor-pointer ${active ? "badge-accent" : "badge-soft badge-accent"}`}
              onClick={() => {
                const next = !active;
                setWhitelistedFilter(false);
                setPriorityFilter(p.id === "priorities" ? next : false);
                setBreachedFilter(p.id === "breached" ? next : false);
                setPage(1);
                setSelectedIds(new Set());
              }}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <span className="loading loading-spinner loading-lg"></span>
        </div>
      ) : vendors.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center">
            <h2 className="card-title justify-center">All caught up!</h2>
            <p className="text-base-content/60">
              {search ? "No lists match your search" : "No bulk email detected"}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <BulkActionBar eligible={eligibleVendors} selected={selectedIds} onSelect={setSelectedIds}
              actions={[
                { label: "Unsubscribe", icon: BellOff, onClick: () => openBatch("unsubscribe") },
                { label: "Report spam", icon: Flag, onClick: () => openBatch("spam") },
                { label: "Move to trash", icon: Trash2, onClick: () => openBatch("trash") },
              ]}
            />

            {vendors.map((vendor) => {
              const isExpanded = expandedRows.has(vendor.id);
              const sharedDomain = !isVendorDomain(vendor.root_domain);
              const messages = messagesCache.get(vendor.id);
              const displayName =
                vendor.name || vendor.root_domain || "Unknown";

              return (
                <div
                  key={vendor.id}
                  className="card bg-base-200 overflow-visible rounded-2xl"
                >
                  <div
                    className={`group p-4 cursor-pointer hover:bg-base-300 transition-colors ${
                      isExpanded ? "rounded-t-2xl" : "rounded-2xl"
                    }`}
                    onClick={() => handleToggleExpand(vendor)}
                  >
                    <div className={`${ROW_GRID} w-full`}>
                      {/* Checkbox column */}
                      {vendor.has_rfc8058 || vendor.has_mailto_unsub ? (
                        <input
                          type="checkbox"
                          className="checkbox checkbox-sm"
                          checked={selectedIds.has(vendor.id)}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(vendor.id);
                            else next.delete(vendor.id);
                            setSelectedIds(next);
                          }}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : (
                        <input
                          type="checkbox"
                          className="checkbox checkbox-sm"
                          disabled
                          title={sharedDomain ? "This group may include several companies" : "Requires manual unsubscribe"}
                        />
                      )}

                      <ChevronRight
                        className={`w-5 h-5 text-base-content/50 shrink-0 transition-transform ${
                          isExpanded ? "rotate-90" : ""
                        }`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />

                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium truncate">
                          {displayName}
                        </span>
                        {sharedDomain && <span className="badge badge-sm shrink-0">Shared domain</span>}
                        {vendor.breachInfo && vendor.breachInfo.length > 0 && (
                          <span
                            className="shrink-0 leading-none"
                            title={vendor.breachInfo.some(b => b.likelyAffected) ? "You likely had an account when a breach occurred" : "Domain appears on a known breach list"}
                          >
                            {vendor.breachInfo.some(b => b.likelyAffected) ? "⚠️" : "ℹ️"}
                          </span>
                        )}
                        <span
                          className="badge badge-sm badge-soft badge-neutral text-base-content/60 shrink-0 tabular-nums"
                          title="Emails"
                        >
                          {vendor.message_count}
                        </span>
                      </div>

                      {/* Action buttons */}
                      <div
                        className={`flex items-center gap-2 transition-opacity ${isExpanded ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {vendor.root_domain && (
                          <button
                            className="btn btn-outline btn-xs text-base-content/50 hover:border-base-content/80 hover:text-base-content/80"
                            onClick={(e) => handleWhitelistClick(e, vendor)}
                            aria-label="Whitelist"
                          >
                            Whitelist
                          </button>
                        )}
                        <button
                          className="btn btn-ghost btn-sm btn-square tooltip tooltip-top text-base-content/50 hover:bg-base-content/10 hover:text-base-content/80"
                          data-tip="Unsubscribe"
                          disabled={sharedDomain}
                          onClick={(e) => handleUnsubscribeClick(e, vendor)}
                          aria-label="Unsubscribe"
                        >
                          <BellOff className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                        <button
                          className="btn btn-ghost btn-sm btn-square tooltip tooltip-top text-base-content/50 hover:bg-base-content/10 hover:text-base-content/80"
                          data-tip="Report spam"
                          disabled={sharedDomain}
                          onClick={(e) => handleSpamClick(e, vendor)}
                          aria-label="Report spam"
                        >
                          <Flag className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                        <button
                          className="btn btn-ghost btn-sm btn-square tooltip tooltip-top text-base-content/50 hover:bg-base-content/10 hover:text-base-content/80"
                          data-tip="Move to trash"
                          disabled={sharedDomain}
                          onClick={(e) => handleTrashClick(e, vendor)}
                          aria-label="Move to trash"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </div>

                      <div className="text-sm text-base-content/60 tabular-nums text-right justify-self-end">
                        {formatRelativeDate(vendor.last_seen ?? 0)}
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-base-300 bg-base-300/50 rounded-b-2xl">
                      <div className="px-4 pt-3 pb-2 flex items-center gap-2">
                        <span className="text-sm font-medium text-base-content/60">
                          {vendor.root_domain ?? vendor.name}
                        </span>
                        <button
                          className="btn btn-ghost btn-xs text-base-content/40 hover:text-base-content"
                          onClick={(e) => {
                            e.stopPropagation();
                            const groupKey = companyKey(vendor);
                            navigate(`/accounts/${encodeURIComponent(groupKey)}`);
                          }}
                        >
                          View details
                          <ChevronRight className="w-3 h-3" strokeWidth={2} />
                        </button>
                      </div>
                      {messages === undefined ? (
                        <div className="p-4 flex justify-center">
                          <span className="loading loading-spinner loading-sm"></span>
                        </div>
                      ) : messages.length === 0 ? (
                        <div className="p-4 text-center text-base-content/50">
                          No messages found
                        </div>
                      ) : (
                        <div className="divide-y divide-base-300">
                          {messages.map((msg) => (
                            <button
                              key={msg.id}
                              type="button"
                              className="w-full px-4 py-3 flex items-center gap-4 text-left hover:bg-base-200 transition-colors"
                              onClick={() => setOpenMessageId(msg.id)}
                            >
                              <span className="text-sm text-base-content/50 shrink-0 w-24">
                                {formatRelativeDate(msg.date)}
                              </span>
                              <span className="text-sm truncate">
                                {msg.subject ?? "(No subject)"}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end items-center gap-1">
            <button
              className="btn btn-sm btn-ghost btn-circle"
              disabled={page === 1}
              onClick={() => handlePageChange(page - 1)}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm tabular-nums text-base-content/60 px-1">
              {page} / {totalPages}
            </span>
            <button
              className="btn btn-sm btn-ghost btn-circle"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </>
      )}

      {renderModal()}
      {openMessageId && (
        <PlainTextMessageModal messageId={openMessageId} onClose={() => setOpenMessageId(null)} />
      )}
    </div>
  );
}
