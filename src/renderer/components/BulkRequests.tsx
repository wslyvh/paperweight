import { useEffect, useState } from "react";
import type { GdprRequestType, PrivacyRequest, Vendor } from "@shared/types";
import { ancientAccountWarning, validAddress } from "@shared/gdpr/contact";
import { buildRequestEmail } from "@shared/gdpr/templates";
import { requireSameMailbox, viewedMailboxEmail } from "../hooks/useAccounts";
import { canAccountSend } from "../utils/account";
import ActionModal from "./ActionModal";

interface Row {
  vendor: Vendor;
  request?: PrivacyRequest;
  status?: string;
  recovery?: { messageId?: string };
}

interface Props {
  vendors: Vendor[];
  type: GdprRequestType;
  onClose: () => void;
}

export default function BulkRequests({ vendors, type, onClose }: Props) {
  const [origin] = useState(viewedMailboxEmail);
  const [rows, setRows] = useState<Row[]>([]);
  const [progress, setProgress] = useState("Preparing requests…");
  const [sent, setSent] = useState<number>();
  const done = sent !== undefined;
  const [error, setError] = useState("");
  const deletion = type === "deletion";

  useEffect(() => {
    let cancelled = false;
    async function prepare() {
      const account = await window.api.getAccountInfo();
      requireSameMailbox(origin);
      if (!canAccountSend(account)) {
        setError("Connect a sending account in Settings first.");
        return;
      }
      const seen = new Set<string>();
      const prepared: Row[] = [];
      for (const vendor of vendors) {
        if (cancelled) return;
        requireSameMailbox(origin);
        const key = vendor.root_domain ?? vendor.company_slug ?? String(vendor.id);
        const row: Row = { vendor };
        prepared.push(row);
        try {
          const { request, active } = await window.api.requestDefaults(vendor.id, key, type);
          row.request = request;
          const { requester, recipient } = request;
          const pair = `${recipient}:${requester}`.toLowerCase();
          if (active) row.status = "Request already open";
          else if (!recipient) row.status = "No usable email. Review manually.";
          else if (!validAddress(requester)) row.status = "Check account email";
          else if (seen.has(pair)) row.status = "Duplicate request";
          else seen.add(pair);
        } catch {
          row.status = "Could not prepare request";
        }
      }
      if (!cancelled) setRows(prepared);
    }
    prepare()
      .catch(() => { if (!cancelled) setError("Could not prepare requests. Check your mailbox."); })
      .finally(() => { if (!cancelled) setProgress(""); });
    return () => { cancelled = true; };
  }, [vendors, origin, type]);

  const ready = rows.filter(row => !row.status);
  const aliases = ready.some(row => row.request?.requester.toLowerCase() !== origin?.toLowerCase());

  async function run() {
    let opened = sent ?? 0;
    const updated = rows.map(row => ({ ...row }));
    const pending = updated.filter(row => done ? row.recovery : !row.status);
    let stopped = false;
    for (const [i, next] of pending.entries()) {
      if (!next.request) continue;
      if (stopped) {
        next.status = "Skipped · mailbox unavailable";
        continue;
      }
      setProgress(done ? "Recording sent requests…" : `Sending ${i + 1} of ${pending.length}…`);
      try {
        requireSameMailbox(origin);
        const result = await window.api.sendPrivacyRequest(next.request, next.recovery);
        if (result.status === "sent") {
          opened++;
          next.status = "Sent · case opened";
          next.recovery = undefined;
        } else if (result.status === "sent_case_failed") {
          next.status = "Sent · case not recorded";
          next.recovery = { messageId: result.messageId };
        } else if (result.status === "active_case_exists") {
          next.status = "Request already open";
          next.recovery = undefined;
        } else if (!done) {
          next.status = "Send failed";
          stopped = !!result.mailboxUnavailable;
        }
      } catch {
        stopped = viewedMailboxEmail() !== origin;
        if (!done) next.status = stopped ? "Mailbox changed" : "Check sent mail before retrying";
      }
      if (!done && !stopped && i + 1 < pending.length) {
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }
    setRows(updated);
    setSent(opened);
    setProgress("");
  }

  const recovery = rows.some(row => row.recovery);
  const title = deletion ? "Request data deletion" : "Request data access";
  const sendLabel = `Send ${ready.length} ${type} request${ready.length === 1 ? "" : "s"}`;
  return (
    <ActionModal
      isOpen
      title={done ? "Request results" : title}
      loading={!!progress}
      error={error}
      onCancel={onClose}
      cancelLabel={recovery ? "Close without recording" : ready.length ? "Cancel" : "Close"}
      confirmLabel={recovery ? "Retry recording only" : ready.length ? sendLabel : undefined}
      confirmVariant={deletion && !done ? "error" : "primary"}
      onConfirm={run}
    >
      {progress ? <p>{progress}</p> : (
        <>
          {!done && ready.length > 0 && (
            <>
              <p>Send individually from <strong>{origin}</strong> and open a case for each request.</p>
              {deletion && <p className="font-medium">Deletion may permanently remove accounts and data.</p>}
              {aliases && <p>Some accounts use a different email. Sending will reveal your connected address.</p>}
            </>
          )}
          {done && <p>{sent} of {rows.length} selected accounts have a new case.</p>}
          {recovery && <p>Retry recording to save missing cases without resending email.</p>}
          <div className="max-h-[45vh] overflow-y-auto divide-y divide-base-300">
            {rows.map(({ vendor, request, status }) => {
              const warning = ancientAccountWarning(vendor);
              return (
                <div key={vendor.id} className="py-2 break-words">
                  <strong>{vendor.name || vendor.root_domain}</strong>
                  {status ? <p>{status}</p> : request && (
                    <>
                      <details>
                        <summary className="cursor-pointer">To {request.recipient}</summary>
                        <pre className="text-xs whitespace-pre-wrap py-2">{buildRequestEmail(request).body}</pre>
                      </details>
                      {request.requester.toLowerCase() !== origin?.toLowerCase() && (
                        <p className="text-xs">Account email: {request.requester}</p>
                      )}
                      {warning && <p className="text-warning">{warning}</p>}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </ActionModal>
  );
}
