/** Reads just enough EDN to change one entry of a map and leave every other byte of the file alone. */

interface Range {
  start: number;
  end: number;
}

const closers: Record<string, string> = { "{": "}", "[": "]", "(": ")" };

/** Past whitespace, commas, comments and discarded forms. */
function skip(edn: string, at: number): number {
  for (;;) {
    at += /^(?:[\s,\uFEFF]+|;[^\n]*)*/.exec(edn.slice(at))![0].length;
    if (!edn.startsWith("#_", at)) return at;
    at = form(edn, skip(edn, at + 2));
  }
}

/** The position after the form that starts at `at`. */
function form(edn: string, at: number): number {
  const char = edn[at];
  if (char === '"') {
    for (let i = at + 1; i < edn.length; i++) {
      if (edn[i] === "\\") i++;
      else if (edn[i] === '"') return i + 1;
    }
  } else if (char in closers) {
    for (let i = skip(edn, at + 1); i < edn.length; i = skip(edn, i)) {
      if (edn[i] === closers[char]) return i + 1;
      i = form(edn, i);
    }
  } else if (char === "#" && edn[at + 1] === "{") {
    return form(edn, at + 1);
  } else if (char === "#" || char === "^") {
    // A tag or metadata, and what it belongs to.
    return form(edn, skip(edn, form(edn, at + 1)));
  } else {
    const token = /^(?:\\.)?[^\s,;"{}[\]()]*/.exec(edn.slice(at))![0];
    if (token) return at + token.length;
  }
  throw new Error("The file is not valid EDN");
}

/** Where the entries of the file's map are, and its closing brace. Null if there is no map. */
function entries(edn: string): { found: [string, Range][]; close: number } | null {
  let at = skip(edn, 0);
  if (at === edn.length) return null;
  if (edn[at] !== "{") throw new Error("The file is not a map");
  const found: [string, Range][] = [];
  for (at = skip(edn, at + 1); edn[at] !== "}"; at = skip(edn, at)) {
    const end = form(edn, at);
    const start = skip(edn, end);
    const value = { start, end: form(edn, start) };
    found.push([edn.slice(at, end), value]);
    at = value.end;
  }
  return { found, close: at };
}

/** The source of a key's value, or undefined. A file that cannot be read has none. */
export function ednGet(edn: string, key: string): string | undefined {
  try {
    const value = entries(edn)?.found.reverse().find(([name]) => name === key)?.[1];
    return value && edn.slice(value.start, value.end);
  } catch {
    return undefined;
  }
}

/** The file with the key's value replaced, or the entry added at the end of the map. */
export function ednSet(edn: string, key: string, value: string): string {
  const map = entries(edn);
  const eol = edn.includes("\r\n") ? "\r\n" : "\n";
  if (!map) return `${edn}${edn && !edn.endsWith("\n") ? eol : ""}{${key} ${value}}${eol}`;
  const old = [...map.found].reverse().find(([name]) => name === key)?.[1];
  if (old) return edn.slice(0, old.start) + value + edn.slice(old.end);
  const entry = map.found.length ? `${eol} ${key} ${value}` : `${key} ${value}`;
  return edn.slice(0, map.close) + entry + edn.slice(map.close);
}
