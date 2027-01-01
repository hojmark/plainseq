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
