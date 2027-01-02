import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const app = "me.hojmark.plainseq";
const apk = "src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk";
const port = 9334;
const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
const output = resolve(args.find((arg) => arg !== "--no-build") ?? "screenshots/android.png");
const dark = output.replace(/(\.[^./]*)?$/, "-dark$1");
const adbBin = process.env.ADB ?? "adb";
const device = process.env.ANDROID_SERIAL;
const adbArgs = (args) => [...(device ? ["-s", device] : []), ...args];
const adb = (...args) => execFileSync(adbBin, adbArgs(args), { encoding: "utf8" });
const adbBuffer = (...args) => execFileSync(adbBin, adbArgs(args), { encoding: null, maxBuffer: 32 * 1024 * 1024 });
const shell = (command) => adb("shell", command);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, check, timeout = 30_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      if (await check()) return;
    } catch (error) {
      last = error;
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ""}`);
}

let socket;
let forwarded = false;
let demoing = false;
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const request = ++id;
    pending.set(request, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id: request, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

const statusBarShown = () =>
  /Window #\d+ Window\{\S+ u0 StatusBar\}:(?:(?!Window #)[^])*?isVisible=true/.test(shell("dumpsys window windows"));
const appFocused = () => shell("dumpsys window").split("\n").some((l) => l.includes("mCurrentFocus") && l.includes(app));

// Demo mode keeps the status bar the same from one run to the next.
const demo = (command) => shell(`am broadcast -a com.android.systemui.demo -e command ${command}`);

/** Click the first matching element, waiting until it exists. */
const click = (selector, text = "") =>
  until(`${selector} "${text}"`, () =>
    evaluate(`(() => {
      const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((e) => e.textContent.includes(${JSON.stringify(text)}));
      element?.click();
      return !!element;
    })()`),
  );

try {
  adb("get-state");
  if (!noBuild) {
    execFileSync("npm", ["run", "tauri", "android", "build", "--", "--debug", "--apk", "--target", "x86_64"], {
      stdio: "inherit",
    });
  } else if (!existsSync(apk)) {
    throw new Error(`APK not found at ${apk}; build it first or omit --no-build`);
  }

  // After a first boot, the status bar ignores the rounded corners until System UI is restarted.
  // Dialogs about that, or about a slow System UI, would dim the screen.
  shell("settings put global hide_error_dialogs 1");
  const systemui = () => shell("pidof com.android.systemui").trim();
  const before = systemui();
  shell("am crash com.android.systemui");
  await until("System UI to restart", () => systemui() !== before && statusBarShown(), 120_000);

  const folder = `plainseq-screenshot-${Date.now()}-${process.pid}`;
  const graph = `/sdcard/${folder}`;
  // Shared storage can refuse writes for a while after the device reports that it has booted.
  await until(
    "shared storage",
    () => {
      shell(`rm -rf ${graph} && mkdir -p ${graph}`);
      adb("push", "sample-graphs/showcase/.", `${graph}/`);
      return true;
    },
    120_000,
  );
  adb("install", "-r", apk);
  shell(`pm clear ${app}`);
  shell(`appops set --uid ${app} MANAGE_EXTERNAL_STORAGE allow`);
  shell(`am start -W -n ${app}/.MainActivity`);

  await until("the WebView debugging socket", () => {
    const pid = shell(`pidof ${app}`).trim();
    if (!shell("cat /proc/net/unix").includes(`webview_devtools_remote_${pid}`)) return false;
    adb("forward", `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
    forwarded = true;
    return true;
  });

  await until("the app page to debug", async () => {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = targets.find((target) => target.type === "page");
    if (!page) return false;
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    };
    return true;
  });

  await click("button", "Add graph folder");
  await click(".picker .results button", folder);
  await click("button", "Open this folder");
  await until("the sample graph", () => evaluate(`document.body.textContent.includes("order seeds")`));

  shell("settings put global sysui_demo_allowed 1");
  demoing = true;
  demo("enter");
  demo("clock -e hhmm 1200");
  demo("battery -e level 100 -e plugged false");
  demo("network -e wifi show -e level 4 -e fully true");
  demo("network -e mobile hide");
  demo("notifications -e visible false");

  mkdirSync(dirname(output), { recursive: true });
  for (const [theme, path] of [["light", output], ["dark", dark]]) {
    // `stale` tells the page from before the reload apart from the new one.
    await evaluate(`window.stale = true; localStorage.setItem("theme", "${theme}"); localStorage.setItem("sidebar-favorites", "true")`);
    await send("Page.reload", { ignoreCache: true });
    await until("the reloaded graph", () => evaluate(`!window.stale && document.body.textContent.includes("order seeds")`));
    await click("h1.title", "Jan 1st, 2027");
    await until("the sample journal page", () => evaluate(`document.querySelector(".layout") && document.body.textContent.includes("plan the raised beds")`));
    await evaluate("document.fonts.ready");
    await sleep(750);
    if (!appFocused() || !statusBarShown()) throw new Error("The app or the status bar is not showing");
    writeFileSync(path, adbBuffer("exec-out", "screencap", "-p"));
    console.log(`Saved Android screenshot to ${path}`);
  }
  console.log(`Showcase graph copied to ${graph}`);
} finally {
  socket?.close();
  if (demoing) {
    try {
      demo("exit");
    } catch {}
  }
  if (forwarded) {
    try {
      adb("forward", "--remove", `tcp:${port}`);
    } catch {}
  }
}
