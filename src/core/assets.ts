/** The files of a graph that are not Markdown, such as images, live in `assets/`. */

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

const mediaTypes: Record<"audio" | "video", Record<string, string>> = {
  audio: { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", opus: "audio/ogg" },
  video: { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", ogv: "video/ogg" },
};

const textTypes = /\.(txt|md|org|csv|tsv|json|edn|ya?ml|toml|xml|log)$/i;

/** How the file can be shown. */
export function assetType(path: string): { kind: "image" | "audio" | "video" | "text" | "other"; type?: string } {
  const image = imageType(path);
  if (image) return { kind: "image", type: image };
  const extension = /\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? "";
  for (const kind of ["audio", "video"] as const) {
    if (mediaTypes[kind][extension]) return { kind, type: mediaTypes[kind][extension] };
  }
  return { kind: textTypes.test(path) ? "text" : "other" };
}

/**
 * For what Logseq keeps for a PDF, the PDF's path: its highlights in `name.edn`, and pictures of
 * highlighted areas in `name/`. Null for other files.
 */
export function pdfOf(path: string, all: string[]): string | null {
  const stem = /^(.*)\.edn$/.exec(path)?.[1] ?? /^(assets\/.+)\/[^/]+\.(png|jpe?g)$/i.exec(path)?.[1];
  return (stem && all.find((other) => other.slice(0, -4) === stem && /\.pdf$/i.test(other))) || null;
}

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
/** A new file in `assets/` for an image, and the Markdown that shows it from a page or journal. */
export function newAsset(name: string, type: string, now = Date.now(), index = 0): { path: string; link: string } {
  const dot = name.lastIndexOf(".");
  const known = Object.keys(imageTypes).find((ext) => imageTypes[ext] === type);
  const extension = dot > 0 && imageType(name) ? name.slice(dot + 1).toLowerCase() : (known ?? "png");
  const stem = (dot > 0 ? name.slice(0, dot) : name).replace(/[\s\[\](){}<>#?%*:"|/\\]+/g, "_").replace(/^\.+/, "") || "image";
  const file = `${stem}_${now}_${index}.${extension}`;
  return { path: `assets/${file}`, link: `![${stem}.${extension}](../assets/${file})` };
}
