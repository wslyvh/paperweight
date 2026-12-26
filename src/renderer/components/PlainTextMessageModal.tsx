import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { MessageDetail } from "@shared/types";
import { formatAbsoluteDate } from "@shared/formatting";

interface PlainTextMessageModalProps {
  messageId: string | null;
  onClose: () => void;
}

export default function PlainTextMessageModal({
  messageId,
  onClose,
}: PlainTextMessageModalProps): ReactElement | null {
  const [message, setMessage] = useState<MessageDetail>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!messageId) {
      setMessage(undefined);
      setError("");
      return;
    }

    setLoading(true);
    setMessage(undefined);
    setError("");
    window.api.getMessageDetail(messageId)
      .then((detail) => {
        if (!detail) setError("Message not found");
        else setMessage(detail);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not open message"))
      .finally(() => setLoading(false));
  }, [messageId]);

  if (!messageId) return null;

  return (
    <dialog className="modal modal-open">
      <div className="modal-box max-w-3xl h-[min(80vh,720px)] flex flex-col">
        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <span className="loading loading-spinner loading-lg"></span>
          </div>
        ) : error ? (
          <div className="alert alert-error">{error}</div>
        ) : message ? (
          <>
            <div className="border-b border-base-300 pb-4 pr-10">
              <h3 className="font-semibold text-lg break-words">
                {message.subject ?? "(No subject)"}
              </h3>
              <p className="text-sm text-base-content/60 mt-1 break-words">
                {message.sender_name ? `${message.sender_name} <${message.sender_email}>` : message.sender_email}
              </p>
              <p className="text-xs text-base-content/40 mt-1">
                {formatAbsoluteDate(message.date)}
              </p>
            </div>
            {message.body_text ? (
              <pre className="flex-1 overflow-auto whitespace-pre-wrap break-words font-sans text-sm leading-relaxed py-4">
                {message.body_text}
              </pre>
            ) : (
              <p className="flex-1 text-sm text-base-content/50 py-4">
                {message.body_preview || "No message text is stored."}
              </p>
            )}
            {message.body_state === "truncated" && (
              <p className="text-xs text-warning border-t border-base-300 pt-3">
                This message text was truncated during analysis.
              </p>
            )}
          </>
        ) : null}
        <div className="modal-action mt-0">
          <button className="btn btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>
      <button
        className="modal-backdrop"
        aria-label="Close message"
        onClick={onClose}
      />
    </dialog>
  );
}
