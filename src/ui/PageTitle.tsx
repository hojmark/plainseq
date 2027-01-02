import { useState } from "react";
import { Confirm } from "./Confirm";

interface Props {
  title: string;
  icon?: string;
  /** Null where the page cannot be renamed. */
  rename: ((to: string) => Promise<void>) | null;
  /** Whether renaming to `to` only moves the links there, this page having no file and that one existing. */
  linksTo: (to: string) => boolean;
}

/** The heading of a page, which is clicked to rename it, as in Logseq. */
export function PageTitle({ title, icon, rename, linksTo }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const cancel = () => {
    setAsking(false);
    setDraft(null);
  };

  return (
    <div className="page-title">
      {draft === null ? (
        <h1 className={rename ? "title renamable" : "title"} onClick={() => rename && setDraft(title)}>
          {icon && <span aria-hidden>{icon} </span>}
          {title}
        </h1>
      ) : (
        <>
          {icon && (
            <span className="title title-icon" aria-hidden>
              {icon}{" "}
            </span>
          )}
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
                if (draft.trim() && draft.trim() !== title) setAsking(true);
                else cancel();
              }
            }}
          />
        </>
      )}
      {asking && (
        <Confirm
          label="Rename page"
          message={
            linksTo(draft!.trim())
              ? `“${draft!.trim()}” already exists. Point all links and tags to “${title}” at it?`
              : `Rename the page to “${draft!.trim()}”?`
          }
          detail={linksTo(draft!.trim()) ? undefined : "Links and tags pointing to it are updated."}
          action="Rename"
          run={() => rename!(draft!.trim())}
          close={cancel}
        />
      )}
    </div>
  );
}
