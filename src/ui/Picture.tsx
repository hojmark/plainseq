import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { imageType } from "../core/assets";

/** Resolves to a URL that shows the file at a path in `assets/`. */
export type Assets = (path: string) => Promise<string>;

export const AssetsContext = createContext<Assets | null>(null);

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

interface Props {
  /** A file in `assets/`, or a URL on the web. */
  source: { path: string } | { url: string };
  alt: string;
  metadata: string;
}

export function Picture({ source, alt, metadata }: Props) {
  const assets = useContext(AssetsContext);
  const path = "path" in source ? source.path : null;
  const [loaded, setLoaded] = useState<{ path: string; url: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [large, setLarge] = useState(false);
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
    if (!large) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setLarge(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [large]);

  if (missing) return <span className="missing">Picture not found: {path}</span>;
  if (!url) return null;
  // The click must not reach the block, which would open it for editing.
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setLarge(!large);
  };
  return (
    <>
      <img className="picture" src={url} alt={alt} style={size(metadata)} referrerPolicy="no-referrer" onClick={toggle} />
      {large &&
        createPortal(
          <div className="overlay lightbox" onClick={toggle}>
            <img src={url} alt={alt} referrerPolicy="no-referrer" />
          </div>,
          document.body,
        )}
    </>
  );
}
