import { useState } from "react";
import { MARKETING_ACTION_TYPES, type UnsubscribeEntry } from "@shared/types";
import { unsubscribeMethod } from "@shared/unsubscribe";
import { useActionAccess } from "../context/LicenseContext";
import { requireSameMailbox, viewedMailboxEmail } from "../hooks/useAccounts";
import ActionModal from "./ActionModal";

interface Props {
  vendorId: number;
  name: string;
  entry: UnsubscribeEntry;
  alternatives: UnsubscribeEntry[];
  onClose: (completed: boolean) => void;
}

function description(entry: UnsubscribeEntry, name: string) {
  switch (unsubscribeMethod(entry)) {
    case "one_click":
      return <>Paperweight will automatically send an unsubscribe request to <strong>{name}</strong>.</>;
    case "email":
      return <>Paperweight will send an unsubscribe email from your account to <strong>{name}</strong>.</>;
    case "browser":
      return <>The unsubscribe page for <strong>{name}</strong> will open in your browser. Complete the process there.</>;
  }
}

export default function UnsubscribeModal({ vendorId, name, entry, alternatives, onClose }: Props) {
  const allowAction = useActionAccess();
  const [origin] = useState(viewedMailboxEmail);
  const [phase, setPhase] = useState<"confirm" | "failure" | "success" | { manualUrl: string }>("confirm");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [trashAlso, setTrashAlso] = useState(true);

  async function run(action: () => Promise<void>) {
    if (!allowAction("execute")) return;
    setLoading(true);
    setError(undefined);
    try {
      requireSameMailbox(origin);
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete the action.");
    } finally {
      setLoading(false);
    }
  }

  function attempt(selected: UnsubscribeEntry) {
    return run(async () => {
      const result = await window.api.unsubscribeVendor(vendorId, selected);
      if (result.status === "manual_required" && result.url) {
        requireSameMailbox(origin);
        await window.api.openUnsubscribeUrl(result.url);
        // The stored target may include brackets that the browser URL omits.
        setPhase({ manualUrl: selected.url });
      } else if (result.status === "unsubscribed") {
        setPhase("success");
      } else {
        setPhase("failure");
        setError(result.error ?? "This unsubscribe method is no longer available.");
      }
    });
  }

  function done() {
    return run(async () => {
      if (typeof phase === "object") {
        await window.api.markListUnsubscribed(vendorId, phase.manualUrl);
        setPhase("success");
      }
      if (trashAlso) {
        requireSameMailbox(origin);
        const result = await window.api.trashVendorMessages(vendorId, [...MARKETING_ACTION_TYPES]);
        if (!result.success) {
          setError(result.error ?? "Unsubscribed, but couldn't move emails to trash.");
          return;
        }
      }
      onClose(true);
    });
  }

  function reportSpam() {
    return run(async () => {
      const result = await window.api.reportSpamVendor(vendorId);
      if (result.success) onClose(true);
      else setError(result.error ?? "Failed to report spam.");
    });
  }

  const modal = {
    isOpen: true, title: "Unsubscribe", loading, error,
    onCancel: () => onClose(phase === "success" && !error),
  };
  if (phase === "confirm") {
    return (
      <ActionModal {...modal} confirmLabel="Unsubscribe" confirmVariant="primary" onConfirm={() => attempt(entry)}>
        <p>{description(entry, name)}</p>
      </ActionModal>
    );
  }
  if (phase === "failure") {
    return (
      <ActionModal {...modal} secondaryLabel="Mark as spam" secondaryVariant="neutral" onSecondary={reportSpam}>
        <p>Couldn't automatically unsubscribe from <strong>{name}</strong>.</p>
        {alternatives.length > 0 && (
          <div className="space-y-2 mt-1">
            <p className="text-base-content/60">Try another method:</p>
            {alternatives.map(other => (
              <div key={other.url} className="flex items-center justify-between gap-4">
                <span className="text-base-content/80">{description(other, name)}</span>
                <button className="btn btn-primary btn-sm shrink-0" disabled={loading} onClick={() => attempt(other)}>
                  Try
                </button>
              </div>
            ))}
          </div>
        )}
      </ActionModal>
    );
  }

  const manual = phase !== "success";
  return (
    <ActionModal {...modal}
      confirmLabel={manual ? "Yes, mark done" : "Done"} confirmVariant="primary" onConfirm={done}
      secondaryLabel={manual ? "No, mark as spam" : undefined} secondaryVariant="neutral" onSecondary={reportSpam}
    >
      {manual
        ? <p>Did you successfully unsubscribe from <strong>{name}</strong>?</p>
        : <p>Successfully unsubscribed from <strong>{name}</strong>.</p>}
      <label className="flex items-center gap-2 cursor-pointer mt-1">
        <input type="checkbox" className="checkbox checkbox-sm" checked={trashAlso}
          onChange={e => setTrashAlso(e.target.checked)} />
        <span>Also move marketing emails to trash{manual && " when marking unsubscribe done"}</span>
      </label>
    </ActionModal>
  );
}
