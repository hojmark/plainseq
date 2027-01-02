import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

const storageRoot = "/storage/emulated/0";

/** Android has no system dialog that yields a folder path. */
export function FolderPicker({ pick, close }: { pick: (path: string) => void; close: () => void }) {
  const [path, setPath] = useState(storageRoot);
  const [folders, setFolders] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setError(null);
    setFolders([]);
    invoke<string[]>("list_dirs", { path }).then(
      (names) => current && setFolders(names),
      (e) => current && setError(String(e)),
    );
    return () => {
      current = false;
    };
  }, [path, attempt]);

  // Access may have been granted in the system settings in the meantime.
  useEffect(() => {
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener("focus", retry);
    return () => window.removeEventListener("focus", retry);
  }, []);

  return (
    <div className="overlay">
      <div className="modal picker" role="dialog" aria-label="Choose graph folder">
        <code>{path}</code>
        {error && <p>{error}. Check that the app has “All files access”.</p>}
        <div className="results">
          {path !== storageRoot && (
            <button onClick={() => setPath(path.slice(0, path.lastIndexOf("/")))}>↑ Up</button>
          )}
          {folders.map((name) => (
            <button key={name} onClick={() => setPath(`${path}/${name}`)}>
              {name}
            </button>
          ))}
        </div>
        <div className="actions">
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => pick(path)}>Open this folder</button>
        </div>
      </div>
    </div>
  );
}
