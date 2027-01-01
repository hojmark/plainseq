import { isTauri } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";

export const isAndroid = () => isTauri() && /Android/.test(navigator.userAgent);

const listKey = "graphs";
const lastKey = "graph-root";

/** Outside Tauri there is only a built-in sample graph, picked with `?graph=`. */
const sampleName = () => new URLSearchParams(location.search).get("graph") ?? "features";

export function knownGraphs(): string[] {
  if (!isTauri()) return [sampleName()];
  let list: string[] = [];
  try {
    list = JSON.parse(localStorage.getItem(listKey) ?? "[]");
  } catch {}
  const last = localStorage.getItem(lastKey);
  return last && !list.includes(last) ? [...list, last] : list;
}

export function initialGraph(): string | null {
  if (!isTauri()) return sampleName();
  return new URLSearchParams(location.search).get("graph") ?? localStorage.getItem(lastKey);
}

export function remember(root: string) {
  const list = knownGraphs();
  localStorage.setItem(listKey, JSON.stringify(list.includes(root) ? list : [...list, root]));
  localStorage.setItem(lastKey, root);
}

/** Removes a graph from the list. Its files are left alone. */
export function forget(root: string) {
  const list = knownGraphs().filter((r) => r !== root);
  localStorage.setItem(listKey, JSON.stringify(list));
  if (localStorage.getItem(lastKey) === root) localStorage.removeItem(lastKey);
}

/** The folder name, with its parent when another graph has the same one. */
export function graphName(root: string, all: string[] = knownGraphs()): string {
  const parts = (path: string) => path.split(/[/\\]/).filter(Boolean);
  const name = parts(root).pop() ?? root;
  const ambiguous = all.some((other) => other !== root && parts(other).pop() === name);
  return ambiguous ? parts(root).slice(-2).join("/") : name;
}

export function newWindow(root: string, failed: (message: string) => void) {
  const window = new WebviewWindow(`graph-${Date.now()}`, {
    url: `index.html?graph=${encodeURIComponent(root)}`,
    title: "Plainseq",
    width: 1000,
    height: 750,
    // The page handles dropped files itself.
    dragDropEnabled: false,
  });
  void window.once("tauri://error", (e) => failed(String(e.payload)));
}
