import { invoke, isTauri } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { IconCheck, IconCopy, IconExternalLink, IconFile, IconFolderArrowRight, IconMusic, IconPlayerPlay, IconTrash } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { assetType } from "../core/assets";
import type { Graph } from "../core/graph";
import type { AssetInfo } from "../core/storage";
import { png } from "./GraphImage";
import { isAndroid } from "./graphs";

const pageSize = 60;
/** Larger text files are not read just for a preview. */
const previewLimit = 200_000;

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

type Failed = (message: string) => void;

/** The content of a file as a URL, once `wanted`. Released again when the card goes. */
function useContent(graph: Graph, { path, mtime }: AssetInfo, wanted: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let created: string | null = null;
    let current = true;
    graph.readAsset(path).then(
      (bytes) => {
        if (!current) return;
        created = URL.createObjectURL(new Blob([bytes as BlobPart], { type: assetType(path).type }));
        setUrl(created);
      },
      () => {},
    );
    return () => {
      current = false;
      if (created) URL.revokeObjectURL(created);
      setUrl(null);
    };
  }, [graph, path, mtime, wanted]);
  return url;
}

/** Whether the element has come near the window yet. */
function useSeen() {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { rootMargin: "200px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return { ref, seen };
}

function Preview({ graph, asset, image }: { graph: Graph; asset: AssetInfo; image: React.RefObject<HTMLImageElement | null> }) {
  const { kind } = assetType(asset.path);
  const { ref, seen } = useSeen();
  // Audio and video can be large, so they wait to be asked for.
  const [play, setPlay] = useState(false);
  const [large, setLarge] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const url = useContent(graph, asset, kind === "image" ? seen : (kind === "audio" || kind === "video") && play);

  useEffect(() => {
    if (kind !== "text" || !seen || asset.size > previewLimit) return;
    graph.readAsset(asset.path).then((bytes) => setText(new TextDecoder().decode(bytes).slice(0, 1000)), () => {});
  }, [graph, asset.path, asset.mtime, seen]);

  useEffect(() => {
    if (!large) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setLarge(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [large]);

  const content = () => {
    if (kind === "image" && url) return <img ref={image} src={url} alt={asset.path} onClick={() => setLarge(true)} />;
    if (kind === "audio" && url) return <audio src={url} controls autoPlay />;
    if (kind === "video" && url) return <video src={url} controls autoPlay />;
    if (kind === "audio" || kind === "video") {
      return (
        <button className="icon" aria-label={`Play ${asset.path}`} onClick={() => setPlay(true)}>
          {kind === "audio" ? <IconMusic size={40} /> : <IconPlayerPlay size={40} />}
        </button>
      );
    }
    if (text !== null) return <pre>{text}</pre>;
    return <IconFile size={40} stroke={1.5} />;
  };

  return (
    <div ref={ref} className="preview">
      {content()}
      {large &&
        url &&
        createPortal(
          <div className="overlay lightbox" onClick={() => setLarge(false)}>
            <img src={url} alt={asset.path} />
          </div>,
          document.body,
        )}
    </div>
  );
}

interface CardProps {
  graph: Graph;
  folder: string;
  asset: AssetInfo;
  uses: { path: string; title: string | null }[];
  open: (title: string) => void;
  recycle: () => void;
  failed: Failed;
}

function Card({ graph, folder, asset, uses, open, recycle, failed }: CardProps) {
  const name = asset.path.slice("assets/".length);
  const { kind } = assetType(asset.path);
  const image = useRef<HTMLImageElement>(null);
  const [copied, setCopied] = useState(false);
  const desktop = isTauri() && !isAndroid();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    if (!image.current) return;
    navigator.clipboard.write([new ClipboardItem({ "image/png": png(image.current) })]).then(
      () => setCopied(true),
      (error) => failed(`Could not copy the image: ${error.message}`),
    );
  };

  return (
    <li className="asset" aria-label={name}>
      <Preview graph={graph} asset={asset} image={image} />
      <div className="name" title={name}>
        {name}
      </div>
      <small>{size(asset.size)}</small>
      <small className="uses">
        {uses.length
          ? uses.map(({ path, title }) =>
              title ? (
                <a
                  key={path}
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    open(title);
                  }}
                >
                  {title}
                </a>
              ) : (
                <span key={path}>{path}</span>
              ),
            )
          : "Unused"}
      </small>
      <div className="actions">
        {desktop && kind !== "image" && (
          <button
            className="icon"
            aria-label="Open in default app"
            title="Open in default app"
            onClick={() => invoke("open_asset", { root: folder, path: asset.path }).catch((e) => failed(`Could not open the file: ${e}`))}
          >
            <IconExternalLink size={18} />
          </button>
        )}
        {desktop && (
          <button
            className="icon"
            aria-label="Show in folder"
            title="Show in folder"
            onClick={() => revealItemInDir(`${folder}/${asset.path}`).catch((e) => failed(`Could not show the file in its folder: ${e}`))}
          >
            <IconFolderArrowRight size={18} />
          </button>
        )}
        {kind === "image" && (
          <button className="icon" aria-label="Copy image" title={copied ? "Copied" : "Copy image"} onClick={copy}>
            {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
          </button>
        )}
        <button
          className="icon"
          aria-label="Delete file"
          title={uses.length ? "Used files cannot be deleted" : "Move to logseq/.recycle"}
          disabled={uses.length > 0}
          onClick={recycle}
        >
          <IconTrash size={18} />
        </button>
      </div>
    </li>
  );
}

interface Props {
  graph: Graph;
  folder: string;
  open: (title: string) => void;
  failed: Failed;
}

export function Assets({ graph, folder, open, failed }: Props) {
  const [assets, setAssets] = useState<AssetInfo[] | null>(null);
  const [query, setQuery] = useState("");
  const [unused, setUnused] = useState(false);
  const [shown, setShown] = useState(pageSize);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(
    () =>
      graph.listAssets().then(
        (list) => setAssets(list.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path))),
        (e) => failed(String(e)),
      ),
    [graph, failed],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(load, 5000);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  if (!assets) return null;
  const uses = graph.assetUses(assets.map((a) => a.path));
  const needle = query.trim().normalize("NFC").toLowerCase();
  const found = assets.filter((a) => a.path.slice(7).normalize("NFC").toLowerCase().includes(needle) && !(unused && uses.get(a.path)!.length));

  const recycle = async (path: string) => {
    setDeleting(null);
    try {
      const user = await graph.recycleAsset(path);
      if (user) failed(`The file is kept, as ${user} uses it.`);
    } catch (error) {
      failed(`Could not delete the file: ${error instanceof Error ? error.message : String(error)}`);
    }
    await load();
  };

  return (
    <div className="assets">
      <div className="filters">
        <input type="search" aria-label="Search assets" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          <input type="checkbox" checked={unused} onChange={(e) => setUnused(e.target.checked)} />
          Unused
        </label>
        <small>{found.length === 1 ? "1 file" : `${found.length} files`}</small>
      </div>
      <ul>
        {found.slice(0, shown).map((asset) => (
          <Card
            key={asset.path}
            graph={graph}
            folder={folder}
            asset={asset}
            uses={uses.get(asset.path)!}
            open={open}
            recycle={() => setDeleting(asset.path)}
            failed={failed}
          />
        ))}
      </ul>
      {found.length > shown && <button onClick={() => setShown(shown + pageSize)}>Show more</button>}
      {deleting && (
        <div className="overlay" onClick={() => setDeleting(null)}>
          <div className="modal confirm" role="dialog" aria-label="Delete file" onClick={(e) => e.stopPropagation()}>
            <p>Move {deleting.slice(7)} to logseq/.recycle?</p>
            <div className="actions">
              <button onClick={() => setDeleting(null)}>Cancel</button>
              <button autoFocus onClick={() => void recycle(deleting)}>
                Move
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
