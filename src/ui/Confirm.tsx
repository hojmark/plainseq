import { useEffect, useState } from "react";

interface Props {
  /** Names the dialog. */
  label: string;
  message: string;
  action: string;
  run: () => Promise<void>;
  close: () => void;
}

export function Confirm({ label, message, action, run, close }: Props) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Nothing else is to happen while the question is open.
      e.stopPropagation();
      if (e.key === "Escape" && !busy) close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close, busy]);

  const confirm = async () => {
    setBusy(true);
    await run();
    close();
  };

  return (
    <div className="overlay" onClick={() => !busy && close()}>
      <div className="modal confirm" role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <p>{message}</p>
        <div className="actions">
          <button disabled={busy} onClick={close}>
            Cancel
          </button>
          <button autoFocus disabled={busy} onClick={confirm}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
