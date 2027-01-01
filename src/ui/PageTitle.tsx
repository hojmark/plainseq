import { IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";

interface Props {
  title: string;
  /** Null where the page cannot be renamed, or deleted. */
  rename: ((to: string) => Promise<void>) | null;
  remove: (() => Promise<void>) | null;
  /** Whether renaming to `to` only moves the links there, this page having no file and that one existing. */
  linksTo: (to: string) => boolean;
}

/** The heading of a page, which is clicked to rename it, as in Logseq. */
export function PageTitle({ title, rename, remove, linksTo }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = () => {
    setAsking(null);
    setDraft(null);
  };

  useEffect(() => {
    if (!asking) return;
    const onKey = (e: KeyboardEvent) => {
      // Nothing else is to happen while the question is open.
      e.stopPropagation();
      if (e.key === "Escape" && !busy) cancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [asking, busy]);

  const confirm = async () => {
    setBusy(true);
    await (asking === "delete" ? remove!() : rename!(draft!.trim()));
    setBusy(false);
    cancel();
  };

  return (
    <div className="page-title">
      {draft === null ? (
        <h1 className={rename ? "title renamable" : "title"} onClick={() => rename && setDraft(title)}>
          {title}
        </h1>
      ) : (
        <input
          className="title"
          aria-label="Page name"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => !asking && cancel()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") cancel();
            else if (e.key === "Enter") {
              e.preventDefault();
              if (draft.trim() && draft.trim() !== title) setAsking("rename");
              else cancel();
            }
          }}
        />
      )}
      {remove && (
        <button className="icon" aria-label="Delete page" title="Delete page" onClick={() => setAsking("delete")}>
          <IconTrash size={18} stroke={1.5} />
        </button>
      )}
      {asking && (
        <div className="overlay" onClick={() => !busy && cancel()}>
          <div className="modal confirm" role="dialog" aria-label={asking === "delete" ? "Delete page" : "Rename page"} onClick={(e) => e.stopPropagation()}>
            <p>
              {asking === "delete"
                ? `Delete the page “${title}”? Its file is moved to logseq/.recycle, and links to it stay.`
                : linksTo(draft!.trim())
                  ? `“${draft!.trim()}” already exists. Point all links and tags to “${title}” at it?`
                  : `Rename the page to “${draft!.trim()}”? Links and tags pointing to it are updated.`}
            </p>
            <div className="actions">
              <button disabled={busy} onClick={cancel}>
                Cancel
              </button>
              <button autoFocus disabled={busy} onClick={confirm}>
                {asking === "delete" ? "Delete" : "Rename"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
