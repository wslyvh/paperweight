import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import logo from "../../../../website/public/icon.png";
import "./story.css";

const Story = lazy(() => import("./Story"));

interface UnwrapButtonProps {
  email: string;
}

export function UnwrapButton({ email }: UnwrapButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        Unwrapped 2026
      </button>
      {open && (
        <UnwrappedDialog key={email} email={email} close={() => setOpen(false)} />
      )}
    </>
  );
}

interface UnwrappedDialogProps extends UnwrapButtonProps {
  close: () => void;
}

function UnwrappedDialog({ email, close }: UnwrappedDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<
    Awaited<ReturnType<typeof window.api.getUnwrapped>> | "error"
  >();
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let active = true,
      finished = false;
    async function load() {
      setResult(undefined);
      try {
        const value = await window.api.getUnwrapped(email);
        if (active) {
          finished = !!value && typeof value === "object";
          setResult(value);
        }
      } catch {
        if (active) setResult("error");
      }
    }
    const unsub = window.api.onSyncProgress((status) => {
      if (finished) return;
      if (status.running) setResult("syncing");
      else void load();
    });
    // Give the dialog a paint before starting the inbox query.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => void load());
    });
    return () => {
      cancelAnimationFrame(frame);
      active = false;
      unsub();
      el.close();
    };
  }, [email]);
  const ready = result && typeof result === "object";
  const waiting = result === "syncing";
  const loading = (
    <section className="uw-wait" role="status">
      <button className="uw-close" onClick={close}>
        Close
      </button>
      <img src={logo} alt="" />
      <small>Paperweight Unwrapped 2026</small>
      <h1>
        {waiting
          ? "Syncing your inbox…"
          : result === null
            ? "No mail to unwrap"
            : result === "error"
              ? "Couldn’t open your inbox"
              : "Unwrapping your inbox…"}
      </h1>
      <p>
        {waiting
          ? "You can close this while Paperweight finishes syncing and analyzing your mail."
          : ready || result === undefined
            ? null
            : "Select Refresh or Reconnect in Paperweight, then try again."}
      </p>
      {(waiting || ready || result === undefined) && (
        <progress className="progress progress-primary w-56" />
      )}
    </section>
  );
  return (
    <dialog
      ref={dialog}
      className="unwrap"
      data-theme="dim"
      aria-label="Paperweight Unwrapped"
      onCancel={close}
    >
      <Suspense fallback={loading}>
        {ready ? <Story data={result} close={close} /> : loading}
      </Suspense>
    </dialog>
  );
}
