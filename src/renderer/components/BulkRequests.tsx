import { prepareBatch, runBatch, type BatchRow } from "@shared/gdpr/batch";
import { useEffect, useState } from "react";
import type { GdprRequestType, Vendor } from "@shared/types";
import { ancientAccountWarning } from "@shared/gdpr/contact";
import { buildRequestEmail } from "@shared/gdpr/templates";
import { requireSameMailbox, viewedMailboxEmail } from "../hooks/useAccounts";
import { canAccountSend } from "../utils/account";
import ActionModal from "./ActionModal";

interface Props {
  vendors: Vendor[];
  type: GdprRequestType;
  onClose: () => void;
}

export default function BulkRequests({ vendors, type, onClose }: Props) {
  const [origin] = useState(viewedMailboxEmail);
  const [rows, setRows] = useState<BatchRow[]>([]);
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
      const prepared = await prepareBatch(vendors, type, window.api.requestDefaults, () => {
        if (cancelled) throw new Error("Cancelled");
        requireSameMailbox(origin);
      });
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
    const updated = await runBatch(rows, window.api.sendPrivacyRequest, done,
      () => requireSameMailbox(origin),
      (index, total) => setProgress(done ? "Recording sent requests…" : `Sending ${index} of ${total}…`),
    );
    setRows(updated);
    setSent(updated.filter(row => row.caseId !== undefined).length);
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
