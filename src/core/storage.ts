export interface FileInfo {
  /** Relative to the graph root, with forward slashes. */
  path: string;
  mtime: number;
}

export interface AssetInfo extends FileInfo {
  size: number;
}

export class ConflictError extends Error {
  constructor() {
    super("The file changed on disk");
  }
}

export interface Storage {
  list(): Promise<FileInfo[]>;
  read(path: string): Promise<string>;
  /** Every file in `assets/`. */
  listAssets(): Promise<AssetInfo[]>;
  /** A file in `assets/`. */
  readAsset(path: string): Promise<Uint8Array>;
  /** Adds a file in `assets/`. Fails if there already is one of that name. */
  writeAsset(path: string, content: Uint8Array): Promise<void>;
  /** Moves a file in `assets/` to `logseq/.recycle/`, never over one that is there. */
  recycleAsset(path: string): Promise<void>;
  /** Moves a page or journal to another path. Fails if there is a file there, or on a conflict. */
  rename(from: string, to: string, expected: string): Promise<void>;
  /** Moves a page or journal to `logseq/.recycle/`, never over one that is there. Fails on a conflict. */
  recycle(path: string, expected: string): Promise<void>;
  /** Fails with ConflictError unless the file still contains `expected` (null: does not exist). */
  write(path: string, expected: string | null, content: string): Promise<number>;
}

export class MemoryStorage implements Storage {
  private files = new Map<string, { content: string; mtime: number }>();
  private clock = 0;
  readonly assets = new Map<string, Uint8Array>();
  readonly recycled = new Map<string, Uint8Array>();

  constructor(initial: Record<string, string> = {}) {
    for (const [path, content] of Object.entries(initial)) this.put(path, content);
  }

  put(path: string, content: string): number {
    this.files.set(path, { content, mtime: ++this.clock });
    return this.clock;
  }

  async list() {
    return [...this.files].filter(([path]) => !path.startsWith("assets/")).map(([path, { mtime }]) => ({ path, mtime }));
  }

  async read(path: string) {
    const file = this.files.get(path);
    if (!file) throw new Error(`No such file: ${path}`);
    return file.content;
  }

  async listAssets() {
    const added = [...this.assets].map(([path, content]) => ({ path, mtime: 0, size: content.length }));
    const initial = [...this.files]
      .filter(([path]) => path.startsWith("assets/"))
      .map(([path, { content, mtime }]) => ({ path, mtime, size: new TextEncoder().encode(content).length }));
    return [...initial, ...added];
  }

  async readAsset(path: string) {
    // The sample's images are among the files it starts with.
    return this.assets.get(path) ?? new TextEncoder().encode(await this.read(path));
  }

  async writeAsset(path: string, content: Uint8Array) {
    if (this.assets.has(path) || this.files.has(path)) throw new Error(`Already exists: ${path}`);
    this.assets.set(path, content);
  }

  async rename(from: string, to: string, expected: string) {
    if (this.files.get(from)?.content !== expected) throw new ConflictError();
    if (this.files.has(to)) throw new Error(`Already exists: ${to}`);
    this.files.delete(from);
    this.put(to, expected);
  }

  async recycle(path: string, expected: string) {
    if (this.files.get(path)?.content !== expected) throw new ConflictError();
    this.discard(path, new TextEncoder().encode(expected));
  }

  async recycleAsset(path: string) {
    this.discard(path, await this.readAsset(path));
  }

  private discard(path: string, content: Uint8Array) {
    const flat = path.replaceAll("/", "_");
    let name = flat;
    for (let n = 1; this.recycled.has(name); n++) name = `${n}_${flat}`;
    this.recycled.set(name, content);
    this.assets.delete(path);
    this.files.delete(path);
  }

  async write(path: string, expected: string | null, content: string) {
    if ((this.files.get(path)?.content ?? null) !== expected) throw new ConflictError();
    return this.put(path, content);
  }
}
