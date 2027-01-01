import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useSyncExternalStore } from "react";
import { isNewer } from "../core/version";

/** In-app updates on Android. Nothing is asked of the network unless they are turned on. */
export type Status =
  | { state: "idle" | "checking" | "current" }
  | { state: "available" | "downloading" | "ready"; version: string }
  | { state: "failed"; message: string };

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

/** Turned on here, and allowed in Android's settings. */
export const updatesOn = () =>
  canUpdate() && localStorage.getItem("updates") === "true" && window.PlainseqAndroid!.canInstall();

export function setUpdates(on: boolean) {
  localStorage.setItem("updates", String(on));
  if (!on) set({ state: "idle" });
  else if (!window.PlainseqAndroid!.canInstall()) window.PlainseqAndroid!.allowInstall();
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

const fail = (error: unknown) => set({ state: "failed", message: error instanceof Error ? error.message : String(error) });

export async function checkForUpdate() {
  if (["checking", "downloading", "ready"].includes(status.state)) return;
  set({ state: "checking" });
  try {
    const { version } = await request("check", () => window.PlainseqAndroid!.checkForUpdate());
    localStorage.setItem("updateChecked", String(Date.now()));
    set(isNewer(version, await getVersion()) ? { state: "available", version } : { state: "current" });
  } catch (error) {
    fail(error);
  }
}

export async function downloadUpdate(version: string) {
  set({ state: "downloading", version });
  try {
    await request("download", () => window.PlainseqAndroid!.downloadUpdate(version));
    set({ state: "ready", version });
    // Android does not let an app in the background open the installer.
    if (document.visibilityState === "visible") await installUpdate();
  } catch (error) {
    fail(error);
  }
}

/** Installing closes the app, so the text being edited is saved first. */
export async function installUpdate() {
  const saving: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent("save-now", { detail: saving }));
  if ((await Promise.all(saving)).includes(null)) return;
  window.PlainseqAndroid!.installUpdate();
}

/** Checks at most once a day: when the app is launched or returned to, and while it stays open. */
export function useDailyCheck() {
  useEffect(() => {
    const check = () => {
      const due = Date.now() - Number(localStorage.getItem("updateChecked")) >= day;
      if (document.visibilityState === "visible" && due && updatesOn()) void checkForUpdate();
    };
    check();
    // Hourly, so that a check is at most an hour late.
    const timer = setInterval(check, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}
