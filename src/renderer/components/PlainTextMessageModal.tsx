import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { MessageDetail } from "@shared/types";

interface PlainTextMessageModalProps {
  messageId: string;
  onClose: () => void;
}

export default function PlainTextMessageModal({ messageId, onClose }: PlainTextMessageModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState<MessageDetail>();
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    window.api.getMessageDetail(messageId).then(
      (detail) => {
        if (!active) return;
        if (detail) setMessage(detail);
        else setError("Message not found");
      },
      () => {
        if (active) setError("Could not open message");
      },
    );
    return () => { active = false; };
  }, [messageId]);

  return (
    <dialog ref={dialog} className="modal" aria-label="Message" onClose={onClose}>
      <div className="modal-box flex flex-col max-w-3xl max-h-[80vh]">
        <form method="dialog" className="absolute right-3 top-3">
          <button className="btn btn-sm btn-circle btn-ghost" aria-label="Close message">
            <X className="w-4 h-4" />
          </button>
        </form>
        {error ? (
          <p className="text-error pr-8">{error}</p>
        ) : !message ? (
          <span className="loading loading-spinner loading-sm" />
        ) : (
          <>
            <div className="border-b border-base-300 pb-4 pr-8 space-y-1 break-words">
              <h3 className="font-semibold text-lg">{message.subject || "(No subject)"}</h3>
              <p className="text-sm text-base-content/70">
                {message.sender_name ? `${message.sender_name} <${message.sender_email}>` : message.sender_email}
              </p>
              <div className="flex items-center gap-2 text-xs text-base-content/60">
                {new Date(message.date).toLocaleString(undefined, {
                  dateStyle: "medium", timeStyle: "short",
                })}
                {message.type && message.type !== "unknown" && (
                  <span className="badge badge-sm badge-soft capitalize">{message.type}</span>
                )}
              </div>
            </div>
            <div className="overflow-y-auto pt-4 text-sm">
              {!message.body_text && message.body_preview && (
                <p className="text-xs text-base-content/60 mb-2">Preview only</p>
              )}
              <p className="whitespace-pre-wrap break-words leading-relaxed">
                {message.body_text || message.body_preview || "No message text is stored."}
              </p>
              {message.body_state === "truncated" && (
                <p className="text-xs text-warning mt-3">This message was truncated during analysis.</p>
              )}
            </div>
          </>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button tabIndex={-1} aria-label="Dismiss message" />
      </form>
    </dialog>
  );
}
