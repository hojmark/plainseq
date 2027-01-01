import { invoke } from "@tauri-apps/api/core";
import { ConflictError, type FileInfo, type Storage } from "./core/storage";

export class TauriStorage implements Storage {
  constructor(private root: string) {}

  list() {
    return invoke<FileInfo[]>("list_files", { root: this.root });
  }

  read(path: string) {
    return invoke<string>("read_file", { root: this.root, path });
  }

  async readAsset(path: string) {
    return new Uint8Array(await invoke<ArrayBuffer>("read_asset", { root: this.root, path }));
  }

  async write(path: string, expected: string | null, content: string) {
    try {
      return await invoke<number>("write_file", { root: this.root, path, expected, content });
    } catch (error) {
      throw error === "conflict" ? new ConflictError() : new Error(String(error));
    }
  }
}
