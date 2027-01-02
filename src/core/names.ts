// Page and journal naming, ported from Logseq (github.com/logseq/og, AGPL-3.0):
// deps/graph-parser/src/logseq/graph_parser/util.cljs and src/main/frontend/util/fs.cljs
// Modified in 2026.

import { ednGet } from "./edn";

export interface Config {
  nameFormat: "triple-lowbar" | "legacy";
  titleFormat: string;
  fileFormat: string;
  favorites: string[];
  journals: boolean;
  /** Plainseq's own, from `logseq/config-plainseq.edn`. */
  assets: boolean;
  issues: boolean;
  /** The page that Home opens when journals are switched off. */
  homePage: string | null;
  showBrackets: boolean;
  underlineLinks: boolean;
  /** Whether new tasks are LATER and NOW, or TODO and DOING. */
  workflow: "now" | "todo";
  timeTracking: boolean;
  clockSeconds: boolean;
  /** Bindings by shortcut id. An empty list disables one. */
  shortcuts: Record<string, string[]>;
}

const quoted = /"((?:[^"\\]|\\.)*)"/g;
const strings = (text: string) => [...text.matchAll(quoted)].map((m) => m[1].replace(/\\(.)/g, "$1"));

function readShortcuts(edn: string): Record<string, string[]> {
  const map = /:shortcuts\s+\{((?:[^{}"]|"(?:[^"\\]|\\.)*")*)\}/.exec(edn)?.[1] ?? "";
  const entries = map.matchAll(/:([^\s"]+)\s+(false|"(?:[^"\\]|\\.)*"|\[(?:\s|"(?:[^"\\]|\\.)*")*\])/g);
  return Object.fromEntries([...entries].map(([, id, value]) => [id, strings(value)]));
}

export function readConfig(edn: string, own = ""): Config {
  const active = edn.replace(/^\s*;.*$/gm, "");
  const string = (key: string) => new RegExp(`${key}\\s+"([^"]*)"`).exec(active)?.[1];
  const favorites = /:favorites\s+\[((?:\s|"(?:[^"\\]|\\.)*")*)\]/.exec(active)?.[1] ?? "";
  const workflow = /:preferred-workflow\s+[:"]?([\w-]+)/.exec(active)?.[1];
  return {
    workflow: workflow && !/now/i.test(workflow) ? "todo" : "now",
    timeTracking: !/:feature\/enable-timetracking\?\s+false/.test(active),
    clockSeconds: !/:with-second-support\?\s+false/.test(active),
    favorites: strings(favorites),
    journals: ednGet(edn, ":feature/enable-journals?") !== "false",
    assets: ednGet(own, ":feature/enable-assets?") === "true",
    issues: ednGet(own, ":feature/enable-issues?") === "true",
    homePage: strings(ednGet(ednGet(edn, ":default-home") ?? "", ":page") ?? "")[0] || null,
    shortcuts: readShortcuts(active),
    showBrackets: !/:ui\/show-brackets\?\s+false/.test(active),
    underlineLinks: ednGet(own, ":ui/underline-links?") !== "false",
    nameFormat: /:file\/name-format\s+:triple-lowbar/.test(active) ? "triple-lowbar" : "legacy",
    titleFormat: string(":journal/page-title-format") ?? "MMM do, yyyy",
    fileFormat: string(":journal/file-name-format") ?? "yyyy_MM_dd",
  };
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export function titleFromFile(fileBody: string, config: Config): string {
  const name = fileBody.normalize("NFC");
  if (config.nameFormat === "legacy") return decode(name.replace(/\./g, "/"));
  return name
    .replace(/___/g, "/")
    .replace(/%[0-9a-f]{2}/gi, decode)
    .split("/")
    .filter(Boolean)
    .join("/");
}

const windowsReserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/;

export function fileFromTitle(title: string, config: Config): string {
  const name = title.replace(/^\/|\/$/g, "").normalize("NFC");
  const encode = (s: string) => encodeURIComponent(s).replace(/\*/g, "%2A");
  if (config.nameFormat === "legacy") return name.replace(/[:*?"<>|]+/g, encode).replace(/\//g, encode);
  let file = name
    .replace(/%(?=[0-9a-f]{2})/gi, "%25")
    .replace(/[:*?"<>|#\\]+/g, encode)
    .replace(/^\./, "%2E");
  if (windowsReserved.test(file) || file.endsWith(".")) file += "/";
  return file.replace(/___|_\/|\/_/g, (s) => s.replace(/_/g, "%5F")).replace(/\//g, "___");
}

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const tokens = /yyyy|yy|MMMM|MMM|MM|M|do|dd|d|EEEE|EEE|EE|E/g;

const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th"));
const pad = (n: number) => String(n).padStart(2, "0");

/** Journal days are `yyyy-MM-dd` strings, which sort chronologically. */
export const toDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function formatDay(day: string, format: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = weekdays[new Date(y, m - 1, d).getDay()];
  const values: Record<string, string> = {
    yyyy: String(y), yy: pad(y % 100),
    MMMM: months[m - 1], MMM: months[m - 1].slice(0, 3), MM: pad(m), M: String(m),
    do: ordinal(d), dd: pad(d), d: String(d),
    EEEE: weekday, EEE: weekday.slice(0, 3), EE: weekday.slice(0, 2), E: weekday.slice(0, 3),
  };
  return format.replace(tokens, (token) => values[token]);
}

export function parseDay(text: string, format: string): string | null {
  const order: string[] = [];
  const pattern = format
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(tokens, (token) => {
      order.push(token);
      if (token === "yyyy") return "(\\d{4})";
      if (token === "do") return "(\\d{1,2})(?:st|nd|rd|th)";
      if (/^(MMM|E)/.test(token)) return "([A-Za-z]+)";
      return "(\\d{1,2})";
    });
  const match = new RegExp(`^${pattern}$`, "i").exec(text);
  if (!match) return null;
  let y = 0, m = 0, d = 0;
  order.forEach((token, i) => {
    const value = match[i + 1];
    if (token.startsWith("y")) y = token === "yy" ? 2000 + Number(value) : Number(value);
    else if (/^MMM/.test(token)) m = months.findIndex((n) => n.toLowerCase().startsWith(value.toLowerCase())) + 1;
    else if (token.startsWith("M")) m = Number(value);
    else if (token.startsWith("d")) d = Number(value);
  });
  return y && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null;
}
