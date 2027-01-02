import { imageType } from "../core/assets";

/** An image dragged from a web page: linked by its address, or a file if the address holds the image itself. */
export function webImage(data: DataTransfer): { link: string } | { file: File } | null {
  const html = data.getData("text/html");
  let url: string | undefined;
  let alt = "";
  if (html) {
    const { body } = new DOMParser().parseFromString(html, "text/html");
    const found = body.querySelectorAll("img");
    // Text dragged along with an image is a selection, and is not replaced by the image.
    if (found.length !== 1 || body.textContent?.trim()) return null;
    url = found[0].getAttribute("src") ?? "";
    alt = found[0].alt;
  } else {
    url = data.getData("text/uri-list").split(/\r?\n/).find((line) => line && !line.startsWith("#"));
  }

  const embedded = /^data:(image\/[\w.+-]+);base64,(.*)$/s.exec(url ?? "");
  if (embedded) {
    // Decoded by hand, as the CSP does not allow fetching a `data:` address.
    const bytes = Uint8Array.from(atob(embedded[2]), (c) => c.charCodeAt(0));
    return { file: new File([bytes], "image", { type: embedded[1] }) };
  }

  let address: URL;
  try {
    address = new URL(url ?? "");
  } catch {
    return null;
  }
  if (address.protocol !== "https:" && address.protocol !== "http:") return null;
  // Without HTML, only the name can tell an image from another link.
  if (!html && !imageType(address.pathname)) return null;
  const name = alt || address.pathname.split("/").at(-1) || "image";
  const target = address.href.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return { link: `![${name.replace(/[\[\]\s]+/g, " ").trim()}](${target})` };
}
