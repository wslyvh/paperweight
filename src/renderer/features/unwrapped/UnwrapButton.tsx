import { lazy, Suspense, useState } from "react";
const Unwrapped = lazy(() => import("./Story"));
export function UnwrapButton({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        Unwrapped 2026
      </button>
      {open && (
        <Suspense fallback={<span className="loading loading-spinner" />}>
          <Unwrapped key={email} email={email} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
