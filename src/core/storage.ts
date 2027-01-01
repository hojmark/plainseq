export interface FileInfo {
  /** Relative to the graph root, with forward slashes. */
  path: string;
  mtime: number;
}

export class ConflictError extends Error {
  constructor() {
    super("The file changed on disk");
  }
}

export interface Storage {
  list(): Promise<FileInfo[]>;
  read(path: string): Promise<string>;
  /** A file in `assets/`. */
  readAsset(path: string): Promise<Uint8Array>;
  /** Fails with ConflictError unless the file still contains `expected` (null: does not exist). */
  write(path: string, expected: string | null, content: string): Promise<number>;
}

export class MemoryStorage implements Storage {
  private files = new Map<string, { content: string; mtime: number }>();
  private clock = 0;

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

  async readAsset(path: string) {
    return new TextEncoder().encode(await this.read(path));
  }

  async write(path: string, expected: string | null, content: string) {
    if ((this.files.get(path)?.content ?? null) !== expected) throw new ConflictError();
    return this.put(path, content);
  }
}
