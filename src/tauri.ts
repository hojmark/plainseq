import { invoke } from "@tauri-apps/api/core";
import { ConflictError, type AssetInfo, type FileInfo, type Storage } from "./core/storage";

export class TauriStorage implements Storage {
  constructor(private root: string) {}

  list() {
    return invoke<FileInfo[]>("list_files", { root: this.root });
  }

  read(path: string) {
    return invoke<string>("read_file", { root: this.root, path });
  }

  listAssets() {
    return invoke<AssetInfo[]>("list_assets", { root: this.root });
  }

  async readAsset(path: string) {
    return new Uint8Array(await invoke<ArrayBuffer>("read_asset", { root: this.root, path }));
  }

  async writeAsset(path: string, content: Uint8Array) {
    // One binary message: a line of JSON, then the file.
    const header = new TextEncoder().encode(`${JSON.stringify({ root: this.root, path })}\n`);
    const message = new Uint8Array(header.length + content.length);
    message.set(header);
    message.set(content, header.length);
    try {
      await invoke("write_asset", message);
    } catch (error) {
      throw new Error(String(error));
    }
  }

  async recycleAsset(path: string) {
    try {
      await invoke("recycle_asset", { root: this.root, path });
    } catch (error) {
      throw new Error(String(error));
    }
  }

  private async change(command: string, args: Record<string, string>) {
    try {
      await invoke(command, { root: this.root, ...args });
    } catch (error) {
      throw error === "conflict" ? new ConflictError() : new Error(String(error));
    }
  }

  rename(from: string, to: string, expected: string) {
    return this.change("rename_file", { from, to, expected });
  }

  recycle(path: string, expected: string) {
    return this.change("recycle_file", { path, expected });
  }

  async write(path: string, expected: string | null, content: string) {
    try {
      return await invoke<number>("write_file", { root: this.root, path, expected, content });
    } catch (error) {
      throw error === "conflict" ? new ConflictError() : new Error(String(error));
    }
  }
}
