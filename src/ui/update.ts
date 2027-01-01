import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useSyncExternalStore } from "react";
import { isNewer } from "../core/version";

/** In-app updates on Android. Nothing is asked of the network unless checking for them is turned on. */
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

export const canUpdate = () => window.PlainseqAndroid?.canUpdate?.() === true;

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
    const { version } = await atLeast(request("check", () => window.PlainseqAndroid!.checkForUpdate()));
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
    await atLeast(request("download", () => window.PlainseqAndroid!.downloadUpdate(version)));
    set({ state: "ready", version });
    // Android does not let an app in the background open the installer.
    if (document.visibilityState === "visible") await installUpdate();
  } catch (error) {
    fail(error, version);
  }
}

/** Installing closes the app, so the text being edited is saved first. */
export async function installUpdate() {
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
    check();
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
