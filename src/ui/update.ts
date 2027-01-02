import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getAllWebviewWindows, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useEffect, useSyncExternalStore } from "react";
import { isNewer } from "../core/version";
import { isAndroid } from "./graphs";

/** In-app updates. Nothing is asked of the network unless checking for them is turned on. */
export type Status =
  | { state: "idle" | "checking" | "current" }
  | { state: "available" | "downloading" | "ready"; version: string }
  | { state: "failed"; message: string; version?: string };

const day = 24 * 60 * 60 * 1000;
const listeners = new Set<() => void>();
let status: Status = { state: "idle" };

const set = (next: Status) => {
  status = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useUpdate = () => useSyncExternalStore(subscribe, () => status);

let linux = false;
/** Whether the desktop side can update is only known once it has answered. */
const asked =
  isTauri() && !isAndroid()
    ? invoke("can_update").then(
        (can) => void (linux = can === true),
        () => {},
      )
    : Promise.resolve();

export const canUpdate = () => linux || window.PlainseqAndroid?.canUpdate?.() === true;

/** On Linux a download is put in place right away, and is used from the next start. */
export const restartsToUpdate = () => linux;

export const updatesOn = () => canUpdate() && localStorage.getItem("updates") === "true";

export function setUpdates(on: boolean) {
  localStorage.setItem("updates", String(on));
  if (!on) set({ state: "idle" });
}

function request(step: "check" | "download", start: () => void) {
  return new Promise<{ version: string }>((resolve, reject) => {
    const done = (event: Event) => {
      const { detail } = event as CustomEvent<{ version: string; error?: string }>;
      if (detail.error) reject(new Error(detail.error));
      else resolve(detail);
    };
    window.addEventListener(`update:${step}`, done, { once: true });
    start();
  });
}

const latest = () =>
  linux
    ? invoke<string>("check_update")
    : request("check", () => window.PlainseqAndroid!.checkForUpdate()).then(({ version }) => version);

const fetchUpdate = (version: string): Promise<unknown> =>
  linux ? invoke("download_update", { version }) : request("download", () => window.PlainseqAndroid!.downloadUpdate(version));

/** Keeps a quick answer from only flashing by. */
async function atLeast<T>(promise: Promise<T>) {
  const shown = new Promise((resolve) => setTimeout(resolve, 500));
  try {
    return await promise;
  } finally {
    await shown;
  }
}

const fail = (error: unknown, version?: string) =>
  set({ state: "failed", message: error instanceof Error ? error.message : String(error), version });

export async function checkForUpdate() {
  if (status.state === "checking" || status.state === "downloading") return;
  // A downloaded update stays ready to install, unless an even newer one turns up.
  const ready = status.state === "ready" ? status.version : undefined;
  if (!ready) set({ state: "checking" });
  try {
    const version = await atLeast(latest());
    localStorage.setItem("updateChecked", String(Date.now()));
    const newer = isNewer(version, await getVersion());
    if (!ready || (newer && version !== ready)) set(newer ? { state: "available", version } : { state: "current" });
  } catch (error) {
    if (!ready) fail(error);
  }
}

export async function downloadUpdate(version: string) {
  set({ state: "downloading", version });
  try {
    await atLeast(fetchUpdate(version));
    set({ state: "ready", version });
    // Android does not let an app in the background open the installer.
    // Restarting unasked would interrupt.
    if (!linux && document.visibilityState === "visible") await installUpdate();
  } catch (error) {
    fail(error, version);
  }
}

/** Every window saves before it closes, and stays open if it cannot. The app starts again once all are closed. */
async function restart() {
  await invoke("restart_on_exit");
  const current = getCurrentWebviewWindow().label;
  const windows = await getAllWebviewWindows();
  for (const window of windows.sort((a) => (a.label === current ? 1 : -1))) await window.close();
}

/** Installing closes the app, so the text being edited is saved first. */
export async function installUpdate() {
  if (linux) return restart();
  const saving: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent("save-now", { detail: saving }));
  if ((await Promise.all(saving)).includes(null)) return;
  window.PlainseqAndroid!.installUpdate();
}

/** Checks at every launch, and then at most once a day while the app stays open or is returned to. */
export function useUpdateChecks() {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible" && updatesOn()) void checkForUpdate();
    };
    const checkDaily = () => {
      if (Date.now() - Number(localStorage.getItem("updateChecked")) >= day) check();
    };
    void asked.then(check);
    // Hourly, so that a check is at most an hour late.
    const timer = setInterval(checkDaily, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", checkDaily);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkDaily);
    };
  }, []);
}

/** "Later" hides one version for a day, also after a restart. */
export function postpone(version: string) {
  localStorage.setItem("updateLater", JSON.stringify({ version, until: Date.now() + day }));
}

export function postponedUntil(version: string): number {
  const later = JSON.parse(localStorage.getItem("updateLater") ?? "null");
  return later?.version === version ? later.until : 0;
}
