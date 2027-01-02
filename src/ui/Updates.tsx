import { IconCheck, IconCircleFilled, IconLoader2, IconX } from "@tabler/icons-react";
import { useEffect, useReducer, useState } from "react";
import { checkForUpdate, downloadUpdate, installUpdate, postpone, postponedUntil, setUpdates, updatesOn, useUpdate } from "./update";

const icons = {
  current: <IconCheck className="status current" role="img" aria-label="Up to date" />,
  waiting: <IconCircleFilled className="status waiting" role="img" aria-label="Update available" />,
  busy: <IconLoader2 className="status busy" role="img" aria-label="Working" />,
  failed: <IconX className="status failed" role="img" aria-label="Failed" />,
};

function Action() {
  const status = useUpdate();
  switch (status.state) {
    case "available":
    case "ready":
      return (
        <>
          {icons.waiting}
          {status.state === "available" ? (
            <button onClick={() => void downloadUpdate(status.version)}>Update to {status.version}</button>
          ) : (
            <button onClick={() => void installUpdate()}>Install {status.version}</button>
          )}
        </>
      );
    case "downloading":
    case "checking":
      return (
        <>
          {icons.busy}
          <span>{"version" in status ? `Downloading ${status.version}…` : "Checking…"}</span>
        </>
      );
    default:
      return (
        <>
          <button onClick={() => void checkForUpdate()}>Check now</button>
          {status.state === "current" && (
            <>
              {icons.current}
              <span>Up to date</span>
            </>
          )}
          {status.state === "failed" && (
            <>
              {icons.failed}
              <span>Update failed: {status.message}</span>
            </>
          )}
        </>
      );
  }
}

export function UpdateSettings() {
  const [on, setOn] = useState(updatesOn);

  return (
    <>
      <label className="updates">
        <span>Check for updates</span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setUpdates(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        <small>Looks for a new release on GitHub at start and daily.</small>
      </label>
      {on && (
        <div className="row updates">
          <span />
          <Action />
        </div>
      )}
    </>
  );
}

/** Shown over the notes when there is a newer version, unless postponed. */
export function UpdateNotice() {
  const status = useUpdate();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const version = "version" in status ? status.version : undefined;
  const wait = version ? postponedUntil(version) - Date.now() : 0;

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(rerender, wait);
    return () => clearTimeout(timer);
  }, [wait]);

  if (!version || wait > 0) return null;
  return (
    <div className="update" role="status">
      <Action />
      <button
        onClick={() => {
          postpone(version);
          rerender();
        }}
      >
        Later
      </button>
    </div>
  );
}
