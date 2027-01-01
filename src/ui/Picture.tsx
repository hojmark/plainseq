import { isTauri } from "@tauri-apps/api/core";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { IconCheck, IconCopy, IconExternalLink, IconFolder, IconPencil, IconTrash } from "@tabler/icons-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { imageType } from "../core/assets";
import { isAndroid } from "./graphs";

/** Resolves to a URL that shows the file at a path in `assets/`. */
export type Assets = (path: string) => Promise<string>;

export const AssetsContext = createContext<Assets | null>(null);

/** The folder of the graph. */
export const FolderContext = createContext("");

export interface PictureActions {
  /** Puts the editor on the picture's block. */
  edit: () => void;
  /** Removes the `nth` link written as `link`, and with `path` also recycles that file. */
  remove: (link: string, nth: number, path: string | null) => void;
  failed: (message: string) => void;
}

/** Given where pictures can be edited and deleted, which is in a block. */
export const PictureContext = createContext<PictureActions | null>(null);

/** Keeps what has been read, so that a picture does not flicker when its block is left again. */
export function assetCache(read: (path: string) => Promise<Uint8Array>): Assets {
  const urls = new Map<string, Promise<string>>();
  return (path) => {
    let url = urls.get(path);
    if (!url) {
      url = read(path).then((bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageType(path) })));
      urls.set(path, url);
      // A missing file may still be syncing.
      url.catch(() => urls.delete(path));
    }
    return url;
  };
}

/** Logseq writes the size after the link, such as `{:height 200, :width 300}`. */
function size(metadata: string): React.CSSProperties {
  const read = (key: string) => Number(new RegExp(`:${key}\\s+(\\d+)`).exec(metadata)?.[1]) || undefined;
  const width = read("width");
  return width ? { width } : { height: read("height") };
}

/** The clipboard only takes PNG. */
function png(image: HTMLImageElement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  // An SVG file need not have a size of its own.
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No picture")))));
}

function Confirm({ file, remove, close }: { file: boolean; remove: (recycle: boolean) => void; close: () => void }) {
  const [recycle, setRecycle] = useState(false);
  return (
    <div className="overlay" onClick={close}>
      <div className="modal confirm" role="dialog" aria-label="Delete picture" onClick={(e) => e.stopPropagation()}>
        <p>Are you sure you want to delete this picture?</p>
        {file && (
          <label>
            <input type="checkbox" checked={recycle} onChange={(e) => setRecycle(e.target.checked)} />
            Also move the file to logseq/.recycle
          </label>
        )}
        <div className="actions">
          <button onClick={close}>Cancel</button>
          <button autoFocus onClick={() => remove(recycle)}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

interface Props {
  /** A file in `assets/`, or a URL on the web. */
  source: { path: string } | { url: string };
  alt: string;
  metadata: string;
  /** The picture's Markdown. */
  link: string;
}

export function Picture({ source, alt, metadata, link }: Props) {
  const assets = useContext(AssetsContext);
  const actions = useContext(PictureContext);
  const folder = useContext(FolderContext);
  const path = "path" in source ? source.path : null;
  const [loaded, setLoaded] = useState<{ path: string; url: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<"large" | "delete" | null>(null);
  const [copied, setCopied] = useState(false);
  // Touch screens cannot hover, so a long press shows the buttons.
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const url = "url" in source ? source.url : loaded?.path === path ? loaded.url : null;

  useEffect(() => {
    if (!path || !assets) return;
    let current = true;
    let retry: ReturnType<typeof setTimeout>;
    assets(path).then(
      (url) => {
        if (!current) return;
        setLoaded({ path, url });
        setMissing(false);
      },
      () => {
        if (!current) return;
        setMissing(true);
        retry = setTimeout(() => setAttempt((n) => n + 1), 5000);
      },
    );
    return () => {
      current = false;
      clearTimeout(retry);
    };
  }, [assets, path, attempt]);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!held) return;
    const release = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setHeld(false);
    window.addEventListener("pointerdown", release, true);
    return () => window.removeEventListener("pointerdown", release, true);
  }, [held]);

  if (missing) return <span className="missing">Picture not found: {path}</span>;
  if (!url) return null;

  const copy = () => {
    // The item is made at once, as writing is only allowed during the click.
    const written = navigator.clipboard.write([new ClipboardItem({ "image/png": png(image.current!) })]);
    written.then(
      () => setCopied(true),
      (error) => actions?.failed(`Could not copy the picture: ${error.message}`),
    );
  };

  const remove = (recycle: boolean) => {
    const same = [...image.current!.closest(".content")!.querySelectorAll<HTMLElement>("[data-link]")].filter(
      (element) => element.dataset.link === link,
    );
    setOpen(null);
    actions!.remove(link, same.indexOf(image.current!), recycle ? path : null);
  };

  const failed = (what: string) => (error: unknown) => actions?.failed(`Could not ${what}: ${error}`);

  return (
    // No click in here may reach the block, which would open it for editing.
    <span ref={box} className={held ? "picture-box held" : "picture-box"} onClick={(e) => e.stopPropagation()}>
      <img
        ref={image}
        className="picture"
        src={url}
        alt={alt}
        data-link={link}
        style={size(metadata)}
        referrerPolicy="no-referrer"
        onClick={() => setOpen("large")}
        onContextMenu={(e) => {
          if (!window.matchMedia("(hover: none)").matches) return;
          e.preventDefault();
          setHeld(true);
        }}
      />
      {/* Keeps the focus, and with it the editor, where it is. */}
      <span className="picture-actions" onMouseDown={(e) => e.preventDefault()}>
        {actions && (
          <button
            aria-label="Edit block"
            title="Edit block"
            onClick={() => {
              setHeld(false);
              actions.edit();
            }}
          >
            <IconPencil />
          </button>
        )}
        {path && isTauri() && !isAndroid() && (
          <button
            aria-label="Show in folder"
            title={`Show in folder: ${folder}/${path}`}
            onClick={() => revealItemInDir(`${folder}/${path}`).catch(failed("show the picture in its folder"))}
          >
            <IconFolder />
          </button>
        )}
        {"url" in source && (
          <button
            aria-label="Open in browser"
            title="Open in browser"
            onClick={() => {
              if (isTauri()) openUrl(source.url).catch(failed("open the picture"));
              else window.open(source.url, "_blank", "noreferrer");
            }}
          >
            <IconExternalLink />
          </button>
        )}
        {/* A picture from the web may not be read back. */}
        {path && (
          <button aria-label="Copy picture" title={copied ? "Copied" : "Copy picture"} onClick={copy}>
            {copied ? <IconCheck /> : <IconCopy />}
          </button>
        )}
        {actions && (
          <button aria-label="Delete picture" title="Delete picture" onClick={() => setOpen("delete")}>
            <IconTrash />
          </button>
        )}
      </span>
      {open &&
        createPortal(
          open === "large" ? (
            <div className="overlay lightbox" onClick={() => setOpen(null)}>
              <img src={url} alt={alt} referrerPolicy="no-referrer" />
            </div>
          ) : (
            <Confirm file={!!path} remove={remove} close={() => setOpen(null)} />
          ),
          document.body,
        )}
    </span>
  );
}
