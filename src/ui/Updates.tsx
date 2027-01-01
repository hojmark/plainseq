import { useEffect, useState } from "react";
import { checkForUpdate, downloadUpdate, installUpdate, setUpdates, updatesOn, useUpdate } from "./update";

function Action() {
  const status = useUpdate();
  switch (status.state) {
    case "available":
      return <button onClick={() => void downloadUpdate(status.version)}>Update to {status.version}</button>;
    case "downloading":
      return <span>Downloading {status.version}…</span>;
    case "ready":
      return <button onClick={() => void installUpdate()}>Install {status.version}</button>;
    case "checking":
      return <span>Checking…</span>;
    default:
      return (
        <>
          <button onClick={() => void checkForUpdate()}>Check now</button>
          {status.state === "current" && <span>Up to date</span>}
          {status.state === "failed" && <span>Update failed: {status.message}</span>}
        </>
      );
  }
}

export function UpdateSettings() {
  const [on, setOn] = useState(updatesOn);

  // The permission is given or taken away in Android's settings.
  useEffect(() => {
    const read = () => setOn(updatesOn());
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);

  return (
    <>
      <label>
        <span>In-app updates</span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setUpdates(e.target.checked);
            setOn(updatesOn());
          }}
        />
        <small>Checks GitHub daily. Needs permission to install apps.</small>
      </label>
      {on && (
        <div className="row">
          <span />
          <Action />
        </div>
      )}
    </>
  );
}

/** Shown over the notes when there is a newer version, until dismissed. */
export function UpdateNotice() {
  const status = useUpdate();
  const [dismissed, setDismissed] = useState("");
  if (!("version" in status) || status.version === dismissed) return null;
  return (
    <div className="update" role="status">
      <Action />
      <button onClick={() => setDismissed(status.version)}>Later</button>
    </div>
  );
}
