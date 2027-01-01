// Drives the installed debug build on a running emulator or device, through the WebView's debugging
// protocol. It grants file access, and replaces /sdcard/plainseq-test and the app's data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const app = "me.hojmark.plainseq";
const apk = "src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk";
const graph = "/sdcard/plainseq-test";
const port = 9333;

const adb = (...args) => execFileSync(process.env.ADB ?? "adb", args, { encoding: "utf8" });
const shell = (command) => adb("shell", command);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const local = mkdtempSync(join(tmpdir(), "plainseq-"));
mkdirSync(join(local, "journals"));
mkdirSync(join(local, "pages"));
const old = "- old entry\n\t- child\n";
writeFileSync(join(local, "journals", "2020_01_01.md"), old);
writeFileSync(join(local, "pages", "Other.md"), "- untouched\n");
mkdirSync(join(local, "assets"));
writeFileSync(join(local, "assets", "a.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>');
writeFileSync(join(local, "journals", "2019_01_01.md"), "- ![picture](../assets/a.svg)\n");

// Shared storage can refuse writes for a while after the device reports that it has booted.
await until(
  "shared storage",
  () => {
    shell(`rm -rf ${graph}`);
    adb("push", local, graph);
    return true;
  },
  120_000,
);
adb("install", "-r", apk);
shell(`pm clear ${app}`);
shell(`appops set --uid ${app} MANAGE_EXTERNAL_STORAGE allow`);
shell(`am start -W -n ${app}/.MainActivity`);

await until("the WebView", () => {
  const pid = shell(`pidof ${app}`).trim();
  if (!shell("cat /proc/net/unix").includes(`webview_devtools_remote_${pid}`)) return false;
  adb("forward", `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
  return true;
});

let socket;
await until("a page to debug", async () => {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = targets.find((t) => t.type === "page");
  if (!page) return false;
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  return true;
});

let id = 0;
const pending = new Map();
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  pending.get(message.id)?.(message);
};
const send = (method, params) =>
  new Promise((resolve, reject) => {
    pending.set(++id, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;

/** Clicks the first element matching `selector` that has the text, waiting for it to appear. */
const click = (selector, text = "") =>
  until(`${selector} "${text}"`, () =>
    evaluate(`(() => {
      const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((e) => e.textContent.includes(${JSON.stringify(text)}));
      element?.click();
      return !!element;
    })()`),
  );
const editing = (value) =>
  until(`editor with "${value}"`, () => evaluate(`document.activeElement?.value === ${JSON.stringify(value)}`));
const type = (text) => send("Input.insertText", { text });
async function press(key, code, text) {
  const event = { key, code: key, windowsVirtualKeyCode: code, text };
  await send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}
const read = (path) => shell(`cat ${graph}/${path}`);
const saved = (path, content) => until(`${path} to be ${JSON.stringify(content)}`, () => read(path) === content);

try {
  // Folder browser, on the device's real storage.
  await click("button", "Add graph folder");
  await click(".picker .results button", "plainseq-test");
  await until("the folder", () => evaluate(`document.querySelector(".picker code").textContent.endsWith("plainseq-test")`));
  await click("button", "Open this folder");

  // A new file.
  const journal = `journals/${shell("date +%Y_%m_%d").trim()}.md`;
  await click("section:first-of-type .block");
  await editing("");
  await type("from the test");
  await press("Enter", 13, "\r");
  await editing("");
  await type("second");
  await saved(journal, "- from the test\n- second\n");

  // An existing file is replaced, not only appended to.
  await click(".block .content", "old entry");
  await editing("old entry");
  await type(" edited");
  await saved("journals/2020_01_01.md", old.replace("old entry", "old entry edited"));
  assert.equal(read("pages/Other.md"), "- untouched\n");

  // A change from outside, as from a sync, appears by itself.
  await evaluate("document.activeElement.blur()");
  shell(`echo '- synced' >> ${graph}/journals/2020_01_01.md`);
  await until("the synced bullet", () => evaluate(`document.body.textContent.includes("synced")`));

  // A long press on a picture shows its buttons, and it can be copied.
  await until("the picture", () =>
    evaluate(`(() => {
      const picture = document.querySelector(".picture");
      picture?.scrollIntoView({ block: "center" });
      return !!picture?.naturalWidth;
    })()`),
  );
  const middle = (selector) =>
    evaluate(`(() => {
      const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
  const touch = async (selector, duration) =>
    send("Input.synthesizeTapGesture", { ...(await middle(selector)), duration, gestureSourceType: "touch" });
  await touch(".picture", 1000);
  await until("the buttons", () => evaluate(`document.querySelector(".picture-actions").offsetWidth > 0`));
  assert.ok(!(await evaluate(`!!document.querySelector(".lightbox")`)), "a long press also enlarged the picture");
  await touch('[aria-label="Copy picture"]', 50);
  await until("the picture to be copied", () => evaluate(`!!document.querySelector('[title="Copied"]')`));
  await touch('[aria-label="Edit block"]', 50);
  await editing("![picture](../assets/a.svg)");

  const names = shell(`ls -A ${graph}/journals ${graph}/pages`);
  assert.ok(!names.includes(".tmp"), `temporary files were left behind:\n${names}`);
  console.log("Android smoke test passed");
} finally {
  socket.close();
  adb("forward", "--remove", `tcp:${port}`);
}
