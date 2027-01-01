/** The files of a graph that are not Markdown, such as pictures, live in `assets/`. */

const imageTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  avif: "image/avif",
};

export const imageType = (path: string): string | undefined => imageTypes[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ""];

/** The file in `assets/` that a link in a page or journal points to, or null if it points elsewhere. */
export function assetPath(url: string): string | null {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {}
  const rest = /^(?:\.\.\/|\.\/|\/)?assets\/(.+)$/.exec(decoded)?.[1];
  if (!rest || rest.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return `assets/${rest}`;
}

// Naming follows Logseq OG (github.com/logseq/og, AGPL-3.0): src/main/frontend/handler/editor.cljs.
// Modified in 2027.
/** A new file in `assets/` for a picture, and the Markdown that shows it from a page or journal. */
export function newAsset(name: string, type: string, now = Date.now(), index = 0): { path: string; link: string } {
  const dot = name.lastIndexOf(".");
  const known = Object.keys(imageTypes).find((ext) => imageTypes[ext] === type);
  const extension = dot > 0 && imageType(name) ? name.slice(dot + 1).toLowerCase() : (known ?? "png");
  const stem = (dot > 0 ? name.slice(0, dot) : name).replace(/[\s\[\](){}<>#?%*:"|/\\]+/g, "_").replace(/^\.+/, "") || "image";
  const file = `${stem}_${now}_${index}.${extension}`;
  return { path: `assets/${file}`, link: `![${stem}.${extension}](../assets/${file})` };
}
