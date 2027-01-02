import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";

const { VITE_RELEASE: release, VITE_REPOSITORY: repository } = import.meta.env;

/** The version of a release build. Other builds are just "dev". */
export function Version() {
  const [version, setVersion] = useState(release ? "" : "dev");

  useEffect(() => {
    if (release) void getVersion().then(setVersion);
  }, []);

  const notes = release && repository && `https://github.com/${repository}/releases/tag/v${version}`;

  return (
    <label>
      <span>Version</span>
      <span className="version-value">
        <code>
          {version} ({__COMMIT__})
        </code>
        {notes && (
          <a
            href={notes}
            onClick={(e) => {
              e.preventDefault();
              void openUrl(notes);
            }}
          >
            What’s new?
          </a>
        )}
      </span>
    </label>
  );
}
