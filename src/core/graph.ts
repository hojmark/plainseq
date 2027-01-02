import { pdfOf } from "./assets";
import { ednGet, ednSet } from "./edn";
import { conflictCopy, findIssues, type Issue } from "./issues";
import { pageProperties, shownText, parseDoc, serialize, type Doc } from "./outline";
import { editFavorites, propertyRename, renameProperty, renameRefs, setTitle, type Renames } from "./rename";
import { fileFromTitle, formatDay, parseDay, readConfig, titleFromFile, type Config } from "./names";
import { ConflictError, type AssetInfo, type Storage } from "./storage";

export interface Page {
  title: string;
  /** Null for pages that are only referenced and have no file yet. */
  path: string | null;
  day: string | null;
}

interface File {
  text: string;
  mtime: number;
  doc: Doc;
}

export const key = (title: string) => title.normalize("NFC").toLowerCase();

export interface BlockMatch {
  page: Page;
  text: string;
  /** Position in the page's blocks, or null for the text above the first one. */
  index: number | null;
}

/** How well a title matches, lower being better, or null if it does not. Both are `key`s. */
function rank(title: string, needle: string, words: string[]): number | null {
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  if (title.includes(needle)) return 2;
  if (words.every((word) => title.includes(word))) return 3;
  // Fuzzy: the letters in order, ranked by how far apart they are.
  let first = -1;
  let at = -1;
  const letters = [...words.join("")];
  for (const letter of letters) {
    at = title.indexOf(letter, at + 1);
    if (at < 0) return null;
    if (first < 0) first = at;
  }
  const gaps = at - first + 1 - letters.length;
  return 4 + gaps / (gaps + 1);
}

/** As written in a link, with `%20` and the like decoded. */
const plain = (text: string) =>
  text
    .replace(/(%[0-9a-f]{2})+/gi, (encoded) => {
      try {
        return decodeURIComponent(encoded);
      } catch {
        return encoded;
      }
    })
    .normalize("NFC");

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1).normalize("NFC");

/** Parses files away from the main thread. A missing or null result is parsed here instead. */
export interface Parser {
  parse(texts: string[]): Promise<(Doc | null)[]>;
  close(): void;
}

/** Below this, starting workers costs more than it saves. */
const parallelFrom = 100;
const batchSize = 25;

function withHomePage(edn: string, title: string): string {
  const home = ednGet(edn, ":default-home");
  const quoted = `"${title.replace(/["\\]/g, "\\$&")}"`;
  return ednSet(edn, ":default-home", ednSet(home?.startsWith("{") ? home : "{}", ":page", quoted).replace(/\r?\n/g, " "));
}

const favorite = (config: Config, title: string) => config.favorites.some((name) => key(name) === key(title));

/** Adds the page first in `:favorites`, as Logseq does, or takes it out. */
function withFavorite(edn: string, title: string, on: boolean): string {
  if (favorite(readConfig(edn), title) === on) return edn;
  let next: string;
  if (on) {
    const list = ednGet(edn, ":favorites") ?? "[]";
    const quoted = `"${title.replace(/["\\]/g, "\\$&")}"`;
    const rest = list.slice(1);
    next = ednSet(edn, ":favorites", `[${quoted}${rest.startsWith("]") ? "" : " "}${rest}`);
  } else {
    next = editFavorites(edn, (name) => (key(name) === key(title) ? null : name));
  }
  if (favorite(readConfig(next), title) !== on) throw new Error("Could not change :favorites in logseq/config.edn");
  return next;
}

/** A change to several files stopped partway. The message says what has been done. */
export class Unfinished extends Error {}

export class Graph {
  config: Config = readConfig("");
  private files = new Map<string, File>();
  private pages = new Map<string, Page>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Files that the last read of the graph could not get. */
  private unread: string[] = [];

  constructor(private storage: Storage, private parser?: () => Parser) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Switches journals on or off, as Logseq saves it. */
  setJournals(on: boolean): Promise<void> {
    return this.setting("logseq/config.edn", (edn) => ednSet(edn, ":feature/enable-journals?", String(on)));
  }

  setHomePage(title: string): Promise<void> {
    return this.setting("logseq/config.edn", (edn) => {
      if (!title && !this.config.homePage) return edn;
      return withHomePage(edn, title);
    });
  }

  isFavorite(title: string): boolean {
    return favorite(this.config, title);
  }

  setFavorite(title: string, on: boolean): Promise<void> {
    return this.setting("logseq/config.edn", (edn) => withFavorite(edn, title, on));
  }

  private setting(path: string, edit: (edn: string) => string): Promise<void> {
    return this.enqueue(async () => {
      const text = this.files.get(path)?.text ?? null;
      const next = edit(text ?? "");
      if (next === (text ?? "")) return;
      await this.save(path, text, next);
    });
  }

  /** Writes a file that was `expected`, and indexes it. Must run in the queue. */
  private async save(path: string, expected: string | null, text: string, doc?: Doc) {
    try {
      const mtime = await this.storage.write(path, expected, text);
      this.set(path, text, mtime, doc);
    } catch (error) {
      if (error instanceof ConflictError) {
        try {
          // An unknown mtime makes the next refresh read the file again.
          this.set(path, await this.storage.read(path), -1);
        } catch {
          this.files.delete(path);
        }
        this.index();
      }
      throw error;
    }
    this.index();
  }

  setAssets(on: boolean): Promise<void> {
    return this.setting("logseq/config-plainseq.edn", (edn) => ednSet(edn, ":feature/enable-assets?", String(on)));
  }

  setIssues(on: boolean): Promise<void> {
    return this.setting("logseq/config-plainseq.edn", (edn) => ednSet(edn, ":feature/enable-issues?", String(on)));
  }

  setUnderlineLinks(on: boolean): Promise<void> {
    return this.setting("logseq/config-plainseq.edn", (edn) => ednSet(edn, ":ui/underline-links?", String(on)));
  }

  listAssets(): Promise<AssetInfo[]> {
    return this.storage.listAssets();
  }

  /** The files that name each attachment, with their page title if they are a page. */
  assetUses(paths: string[]): Map<string, { path: string; title: string | null }[]> {
    const titles = new Map([...this.pages.values()].map((page) => [page.path, page.title]));
    const texts = [...this.files].map(([path, { text }]) => ({ path, title: titles.get(path) ?? null, text: plain(text) }));
    return new Map(
      paths.map((asset) => {
        const name = fileName(asset);
        return [asset, texts.filter(({ text }) => text.includes(name)).map(({ path, title }) => ({ path, title }))];
      }),
    );
  }

  readAsset(path: string): Promise<Uint8Array> {
    return this.storage.readAsset(path);
  }

  addAsset(path: string, content: Uint8Array): Promise<void> {
    return this.enqueue(() => this.storage.writeAsset(path, content));
  }

  /**
   * Moves a file in `assets/` to the recycle folder, unless a page or journal still names it. Returns
   * the path of one that does, or null once the file is moved. A PDF's highlights go with it.
   */
  recycleAsset(path: string): Promise<string | null> {
    return this.enqueue(async () => {
      // Read again where changed on disk. Failing to read a file keeps the attachment.
      const texts: { path: string; text: string }[] = [];
      for (const file of await this.storage.list()) {
        const known = this.files.get(file.path);
        const text = known?.mtime === file.mtime ? known.text : await this.storage.read(file.path);
        texts.push({ path: file.path, text: plain(text) });
      }
      const user = (asset: string) => texts.find(({ text }) => text.includes(fileName(asset)))?.path;
      const used = user(path);
      if (used) return used;
      const all = (await this.storage.listAssets()).map((asset) => asset.path);
      const kept = all.filter((other) => pdfOf(other, all) === path && !user(other));
      // The PDF first, so that a failure never leaves it without its highlights.
      for (const file of [path, ...kept]) await this.storage.recycleAsset(file);
      return null;
    });
  }

  /** Files that the last read could not get, and so are missing from what is shown and searched. */
  unreadable(): readonly string[] {
    return this.unread;
  }

  /** Resolves when the reads and writes asked for so far have finished. */
  settled(): Promise<unknown> {
    return this.queue;
  }

  /** Reads files that are new or changed on disk. Returns whether anything changed. */
  refresh(progress?: (done: number, total: number) => void): Promise<boolean> {
    return this.enqueue(() => this.load(progress));
  }

  private async load(progress?: (done: number, total: number) => void): Promise<boolean> {
    const listed = await this.storage.list();
    let changed = false;
    const seen = new Set(listed.map((f) => f.path));
    for (const path of this.files.keys()) {
      if (!seen.has(path)) changed = this.files.delete(path);
    }
    const stale = listed.filter(({ path, mtime }) => this.files.get(path)?.mtime !== mtime);
    const pool = stale.length >= parallelFrom ? this.parser?.() : undefined;
    const read: { path: string; mtime: number; text: string; doc?: Doc | null }[] = [];
    const parsing: Promise<void>[] = [];
    let batch: typeof read = [];
    let done = listed.length - stale.length;
    let painted = Date.now();
    const unread: string[] = [];

    const paint = async () => {
      if (!progress || Date.now() - painted <= 50) return;
      progress(done, listed.length);
      // Parsing is synchronous, so give the UI a chance to repaint.
      await new Promise((resolve) => setTimeout(resolve));
      painted = Date.now();
    };

    const send = () => {
      const files = batch;
      batch = [];
      if (!pool || !files.length) return;
      parsing.push(
        pool.parse(files.map((f) => f.text)).then((docs) => {
          files.forEach((f, i) => (f.doc = docs[i]));
          done += files.length;
          progress?.(done, listed.length);
        }),
      );
    };

    try {
      for (const { path, mtime } of stale) {
        await paint();
        try {
          const file = { path, mtime, text: await this.storage.read(path) };
          read.push(file);
          if (pool && path.endsWith(".md")) {
            batch.push(file);
            if (batch.length === batchSize) send();
          } else done++;
        } catch (error) {
          done++;
          unread.push(path);
          console.warn(`Skipping ${path}`, error);
        }
      }
      send();
      await Promise.all(parsing);
    } finally {
      pool?.close();
    }

    if (unread.join() !== this.unread.join()) changed = true;
    this.unread = unread;
    // In listed order, which decides between files that claim the same title.
    for (const { path, mtime, text, doc } of read) {
      if (!doc) await paint();
      this.set(path, text, mtime, doc);
      changed = true;
    }
    if (changed) this.index();
    return changed;
  }

  private set(path: string, text: string, mtime: number, parsed?: Doc | null) {
    let doc: Doc;
    try {
      doc = parsed ?? (path.endsWith(".md") ? parseDoc(text) : { preamble: text, blocks: [], eol: "\n", refs: [], preambleRefs: [] });
    } catch (error) {
      console.warn(`Could not parse ${path}`, error);
      doc = { preamble: text, blocks: [], eol: "\n", refs: [], preambleRefs: [] };
    }
    this.files.set(path, { text, mtime, doc });
  }

  private index() {
    this.config = readConfig(
      this.files.get("logseq/config.edn")?.text ?? "",
      this.files.get("logseq/config-plainseq.edn")?.text ?? "",
    );
    this.pages.clear();
    const referenced: string[] = [];
    for (const [path, { doc }] of this.files) {
      const match = /^(journals|pages)\/(?:.*\/)?([^/]+)\.md$/.exec(path);
      if (!match) continue;
      const { title, day } = this.named(match[1], match[2], doc);
      // A copy kept by sync never takes the place of its original.
      const other = this.pages.get(key(title))?.path;
      if (other && conflictCopy.test(path) && !conflictCopy.test(other)) {
        referenced.push(...doc.refs);
        continue;
      }
      this.pages.set(key(title), { title, path, day });
      referenced.push(...doc.refs);
    }
    for (const title of referenced) {
      if (!this.pages.has(key(title))) this.pages.set(key(title), this.missing(title));
    }
  }

  /** What a page or journal file is called. */
  private named(folder: string, stem: string, doc: Doc): { title: string; day: string | null } {
    const day = folder === "journals" ? parseDay(stem, this.config.fileFormat) : null;
    const title =
      /^title:: *(.+?)\r?$/m.exec(pageProperties(doc))?.[1] ??
      (day ? formatDay(day, this.config.titleFormat) : titleFromFile(stem, this.config));
    return { title, day };
  }

  /** A file as it was last read or saved. */
  text(path: string): string | null {
    return this.files.get(path)?.text ?? null;
  }

  /** Looked for when asked, as it takes a pass over every block. */
  issues(assets: string[] = []): Issue[] {
    const notes = [...this.files].flatMap(([path, { doc }]) => {
      const match = /^(journals|pages)\/(?:.*\/)?([^/]+)\.md$/.exec(path);
      if (!match) return [];
      const { title } = this.named(match[1], match[2], doc);
      const page = this.pages.get(key(title));
      return [{ path, title: page?.title ?? title, shown: page?.path === path, doc }];
    });
    const uses = this.assetUses(assets);
    // A PDF's highlights are part of it.
    const unused = assets.filter((asset) => !uses.get(asset)!.length && !pdfOf(asset, assets)).sort();
    return [
      ...findIssues(notes, this.unread, key),
      ...unused.map((path): Issue => ({ kind: "asset", path, detail: "No page or journal refers to it", page: null })),
    ];
  }

  private missing(title: string): Page {
    return { title, path: null, day: parseDay(title, this.config.titleFormat) };
  }

  page(title: string): Page {
    return this.pages.get(key(title)) ?? this.missing(title);
  }

  journal(day: string): Page {
    return this.page(formatDay(day, this.config.titleFormat));
  }

  /** Journal pages that have a file, newest first. */
  journals(): Page[] {
    return [...this.pages.values()]
      .filter((p) => p.day && p.path)
      .sort((a, b) => b.day!.localeCompare(a.day!));
  }

  doc(page: Page): Doc {
    return (page.path && this.files.get(page.path)?.doc) || parseDoc("");
  }

  private pathFor(page: Page): string {
    if (page.path) return page.path;
    return page.day
      ? `journals/${formatDay(page.day, this.config.fileFormat)}.md`
      : `pages/${fileFromTitle(page.title, this.config)}.md`;
  }

  /** The page's `icon::` property. */
  icon(title: string): string | undefined {
    return /^icon:: *(\S.*?)\r?$/m.exec(pageProperties(this.doc(this.page(title))))?.[1];
  }

  /** Applies an edit to the latest version of a page and saves it. */
  update(title: string, edit: (doc: Doc) => Doc): Promise<Doc> {
    return this.enqueue(async () => {
      const page = this.page(title);
      const path = this.pathFor(page);
      const file = this.files.get(path);
      if (file && !page.path) {
        // For example a file whose `title::` names it something else than its file name does.
        const owner = [...this.pages.values()].find((p) => p.path === path)?.title ?? "another page";
        throw new Error(`Not saved: ${path} already belongs to “${owner}”`);
      }
      const doc = file?.doc ?? parseDoc("");
      const next = edit(doc);
      if (next === doc) return doc;
      await this.save(path, file?.text ?? null, serialize(next), next);
      return next;
    });
  }

  /**
   * Renames a page, the pages in its namespace, and what points at them. Returns the files that could
   * not be written and so still have the old name. Renaming again finishes the job, which is why a page
   * without a file can take the name of one that exists: only the links to it change.
   * `kept` says where a property named after the page still has the old name, and why.
   */
  rename(from: string, to: string): Promise<{ title: string; stale: string[]; kept?: string }> {
    return this.enqueue(async () => {
      await this.load();
      if (this.unread.length) {
        throw new Error(`${this.unread.join(", ")} could not be read, and may link to the page`);
      }
      const page = this.page(from);
      const title = to.trim().normalize("NFC");
      if (page.day) throw new Error("Journals cannot be renamed");
      if (!title || /\[\[|\]\]|[\r\n]|^\/|\/$/.test(title)) throw new Error("That is not a valid page name");
      if (parseDay(title, this.config.titleFormat)) throw new Error("That name belongs to a journal");
      if (title === page.title) return { title, stale: [] };

      const old = key(page.title);
      const renames = new Map([[old, title]]);
      for (const [name, other] of this.pages) {
        if (name.startsWith(`${old}/`)) renames.set(name, title + other.title.slice(page.title.length));
        else if (name.includes(`[[${old}]]`)) {
          const inner: Renames = new Map([[old, title]]);
          renames.set(name, other.title.replace(/\[\[([^[\]]+)\]\]/g, (whole, n) => (inner.has(key(n)) ? `[[${title}]]` : whole)));
        }
      }

      const moves = new Map<string, string>();
      const titles = new Map<string, string>();
      for (const [name, next] of renames) {
        if (key(next) !== name && this.pages.get(name)?.path && this.pages.get(key(next))?.path) {
          throw new Error(`A page called “${next}” already exists. Merging pages is not supported`);
        }
        const path = this.pages.get(name)?.path;
        if (!path) continue;
        const target = path.replace(/[^/]+$/, () => `${fileFromTitle(next, this.config)}.md`);
        if (target !== path && this.files.has(target)) throw new Error(`There already is a file ${target}`);
        if (target !== path) moves.set(path, target);
        titles.set(path, next);
      }

      const texts = new Map<string, string>();
      const property = propertyRename(page.title, title, this.files.get("logseq/config.edn")?.text ?? "");
      const keeping: string[] = [];
      for (const [path, file] of this.files) {
        if (!/^(journals|pages)\/.*\.md$/.test(path)) continue;
        let text = renameRefs(file.text, renames);
        if (property) {
          const renamed = renameProperty(text, property.from, property.to);
          text = renamed.text;
          if (renamed.clash) keeping.push(path);
        }
        const next = titles.get(path);
        if (next !== undefined) {
          const named = /^title:: *\S/m.test(pageProperties(file.doc));
          const stem = fileFromTitle(next, this.config);
          if (named || titleFromFile(stem, this.config) !== next) text = setTitle(text, next);
        }
        if (text !== file.text) texts.set(path, text);
      }
      const config = this.files.get("logseq/config.edn");
      if (config) {
        let text = editFavorites(config.text, (name) => renames.get(key(name)) ?? name);
        const home = this.config.homePage && renames.get(key(this.config.homePage));
        if (home) text = withHomePage(text, home);
        if (text !== config.text) texts.set("logseq/config.edn", text);
      }

      // Files first: should one of them fail, nothing else has changed yet.
      const moved: [string, string][] = [];
      try {
        for (const [path, target] of moves) {
          await this.storage.rename(path, target, this.files.get(path)!.text);
          moved.push([path, target]);
        }
      } catch (error) {
        const stuck: string[] = [];
        for (const [path, target] of moved) {
          await this.storage.rename(target, path, this.files.get(path)!.text).catch(() => stuck.push(target));
        }
        await this.load().catch(() => {});
        if (!stuck.length) throw error;
        throw new Unfinished(
          `Only partly renamed: ${stuck.join(", ")} already has the new name, and no links have changed. To finish, rename “${from}” to “${title}” again`,
        );
      }

      const stale: string[] = [];
      for (const path of new Set([...moves.keys(), ...texts.keys()])) {
        const { text } = this.files.get(path)!;
        const target = moves.get(path) ?? path;
        const next = texts.get(path);
        try {
          // An unknown mtime makes the next refresh read the file again.
          const mtime = next === undefined ? -1 : await this.storage.write(target, text, next);
          this.files.delete(path);
          this.set(target, next ?? text, mtime);
        } catch (error) {
          console.warn(`Could not update ${target}`, error);
          this.files.delete(path);
          stale.push(target);
        }
      }
      this.index();
      // The rename is done, whether or not this works.
      await this.load().catch((error) => console.warn("Could not read the graph again", error));
      if (!keeping.length) return { title, stale };
      const why = property!.to ? `the block already has ${property!.to}::` : `“${title}” cannot be a property name`;
      return { title, stale, kept: `${property!.from}:: is unchanged in ${keeping.join(", ")}, as ${why}` };
    });
  }

  /**
   * Moves a page's file to the recycle folder. Links to the page stay. Returns what could not be done
   * after that, if anything.
   */
  delete(title: string): Promise<string | null> {
    return this.enqueue(async () => {
      await this.load();
      const { path } = this.page(title);
      if (!path) return null;
      await this.storage.recycle(path, this.files.get(path)!.text);
      this.files.delete(path);
      let left: string | null = null;
      const config = this.files.get("logseq/config.edn");
      const favorites = `logseq/config.edn could not be updated. Take “${title}” out of :favorites there, if it is listed`;
      if (this.unread.includes("logseq/config.edn")) left = favorites;
      else if (config) {
        const text = editFavorites(config.text, (name) => (key(name) === key(title) ? null : name));
        if (text !== config.text) {
          try {
            const mtime = await this.storage.write("logseq/config.edn", config.text, text);
            this.set("logseq/config.edn", text, mtime);
          } catch (error) {
            console.warn("Could not update the favorites", error);
            config.mtime = -1;
            left = favorites;
          }
        }
      }
      this.index();
      return left;
    });
  }

  backlinks(title: string) {
    const target = key(title);
    return this.sorted()
      .filter((page) => key(page.title) !== target)
      .map((page) => {
        const doc = this.doc(page);
        const refers = (refs: string[]) => refs.some((r) => key(r) === target);
        const blocks = doc.blocks.filter((b) => refers(b.refs)).map(shownText);
        if (refers(doc.preambleRefs)) blocks.unshift(doc.preamble.trim());
        return { page, blocks };
      })
      .filter((result) => result.blocks.length);
  }

  private sorted(): Page[] {
    return [...this.pages.values()].sort((a, b) =>
      a.day || b.day ? (b.day ?? "").localeCompare(a.day ?? "") : a.title.localeCompare(b.title),
    );
  }

  /**
   * Pages whose title matches, best first. All of them for an empty query. A page without a file that
   * only block `typing.index` of page `typing.title` refers to is left out: it is still being typed.
   */
  matchingPages(query: string, typing?: { title: string; index: number }): Page[] {
    const needle = key(query.trim());
    const words = needle.split(/\s+/);
    let elsewhere: Set<string> | undefined;
    const exists = (page: Page) => {
      if (!typing || page.path) return true;
      elsewhere ??= this.refsOutside(typing.title, typing.index);
      return elsewhere.has(key(page.title));
    };
    return this.sorted()
      .flatMap((page) => {
        const score = needle ? rank(key(page.title), needle, words) : 0;
        return score === null ? [] : [{ page, score }];
      })
      .sort((a, b) => a.score - b.score)
      .map(({ page }) => page)
      .filter(exists);
  }

  /** The `key`s of what is referred to anywhere but in one block. */
  private refsOutside(title: string, index: number): Set<string> {
    const own = this.page(title).path;
    const out = new Set<string>();
    for (const [path, { doc }] of this.files) {
      const refs = path === own ? [doc.preambleRefs, ...doc.blocks.filter((_, i) => i !== index).map((b) => b.refs)].flat() : doc.refs;
      for (const ref of refs) out.add(key(ref));
    }
    return out;
  }

  search(query: string): { pages: Page[]; blocks: BlockMatch[] } {
    const needle = key(query.trim());
    if (!needle) return { pages: [], blocks: [] };
    const words = needle.split(/\s+/);
    const sorted = this.sorted();
    const pages = this.matchingPages(query);
    const blocks: BlockMatch[] = [];
    for (const page of sorted) {
      if (!page.path) continue;
      const doc = this.doc(page);
      [doc.preamble, ...doc.blocks.map(shownText)].forEach((text, i) => {
        const haystack = key(text);
        if (words.every((word) => haystack.includes(word))) blocks.push({ page, text, index: i ? i - 1 : null });
      });
    }
    return { pages, blocks };
  }
}
