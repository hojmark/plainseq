import { IconCheck, IconCircleFilled, IconLoader2, IconX } from "@tabler/icons-react";
import { useEffect, useReducer, useState } from "react";
import { checkForUpdate, downloadUpdate, installUpdate, postpone, postponedUntil, restartsToUpdate, setUpdates, updatesOn, useUpdate } from "./update";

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
          {status.state === "available" ? (
            <button onClick={() => void downloadUpdate(status.version)}>Update</button>
          ) : (
            <button onClick={() => void installUpdate()}>{restartsToUpdate() ? "Restart" : "Install"}</button>
          )}
          {icons.waiting}
          <span>
            {status.version} is {status.state === "available" ? "available" : "ready"}
          </span>
        </>
      );
    case "downloading":
      return (
        <>
          {icons.busy}
          <span>Downloading {status.version}…</span>
        </>
      );
    default:
      return (
        <>
          <button disabled={status.state === "checking"} onClick={() => void checkForUpdate()}>
            Check now
          </button>
          {status.state === "checking" && (
            <>
              {icons.busy}
              <span>Checking…</span>
            </>
          )}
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
        <span>Updates</span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setUpdates(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        <small>Check GitHub daily</small>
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
      {status.state === "available" && (
        <>
          <span>Plainseq {version} is available</span>
          <button className="primary" onClick={() => void downloadUpdate(version)}>
            Update
          </button>
        </>
      )}
      {status.state === "downloading" && (
        <>
          {icons.busy}
          <span>Downloading {version}…</span>
        </>
      )}
      {status.state === "ready" && (
        <>
          <span>
            Plainseq {version} is {restartsToUpdate() ? "installed" : "ready to install"}
          </span>
          <button className="primary" onClick={() => void installUpdate()}>
            {restartsToUpdate() ? "Restart" : "Install"}
          </button>
        </>
      )}
      {status.state === "failed" && (
        <>
          {icons.failed}
          <span>Update failed: {status.message}</span>
          <button className="primary" onClick={() => void checkForUpdate()}>
            Check now
          </button>
        </>
      )}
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
