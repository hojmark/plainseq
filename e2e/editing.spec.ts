import { expect, test, type Locator, type Page } from "@playwright/test";

declare const Buffer: any;

const original: Record<string, string> = {
  "journals/2026_01_01.md": "- old day\n",
  "pages/Test.md": "title:: Test\n\n- first\n  id:: 1\n- second\n\t- child\n- ```\n  code\n  ```\n- last\n",
  "pages/Other.md": "- untouched [[Test]]\n",
  "pages/Chores.md": "- TODO water\n- LATER weed\n- TODO stretch\n  SCHEDULED: <2026-12-31 Thu .+1d>\n- notes\n",
};
const page1 = original["pages/Test.md"];

async function switchOn(page: Page, feature: string) {
  await openSettings(page);
  await page.getByRole("tab", { name: "Features" }).click();
  await page.getByRole("switch", { name: feature }).click();
  await page.keyboard.press("Escape");
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
}

async function pageAction(page: Page, name: string) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name }).click();
}

/** Runs the app against a stand-in for the desktop side, holding the files in the page. */
async function open(page: Page, delay = 0, title = "Test") {
  await page.addInitScript(
    ({ files, delay }) => {
      const state = { files: { ...files } as Record<string, string>, versions: {} as Record<string, number> };
      Object.assign(window, { isTauri: true, state });
      localStorage.setItem("graph-root", "/graph");
      const callbacks: ((event: unknown) => unknown)[] = [];
      const listeners: Record<string, number> = {};
      // What the window manager does when the close button is pressed.
      const close = () => callbacks[listeners["tauri://close-requested"]]({ event: "tauri://close-requested", id: 0 });
      Object.assign(window, {
        close,
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
          transformCallback: (callback: (event: unknown) => unknown) => callbacks.push(callback) - 1,
          async invoke(cmd: string, a: { path: string; expected: string | null; content: string; event: string; handler: number }) {
            if (cmd === "plugin:event|listen") return (listeners[a.event] = a.handler);
            if (cmd === "plugin:window|destroy") return Object.assign(state, { closed: { ...state.files } });
            if (cmd === "list_files")
              return Object.keys(state.files).map((path) => ({ path, mtime: state.versions[path] ?? 0 }));
            if (cmd === "read_file") return state.files[a.path];
            if (cmd === "list_assets")
              return Object.keys(state.files)
                .filter((path) => path.startsWith("assets/"))
                .map((path) => ({ path, mtime: 0, size: state.files[path].length }));
            if (cmd === "read_asset") {
              if (!(a.path in state.files)) throw "No such file";
              return new TextEncoder().encode(state.files[a.path]).buffer;
            }
            if (cmd.startsWith("plugin:opener|")) return Object.assign(state, { opener: [cmd.split("|")[1], a] });
            if (cmd === "recycle_asset") {
              state.files[`logseq/.recycle/${a.path.replaceAll("/", "_")}`] = state.files[a.path];
              delete state.files[a.path];
              return null;
            }
            if (cmd === "rename_file" || cmd === "recycle_file") {
              const { from, to, path, expected } = a as unknown as Record<string, string>;
              const source = from ?? path;
              await new Promise((resolve) => setTimeout(resolve, delay));
              if (state.files[source] !== expected) throw "conflict";
              const target = to ?? `logseq/.recycle/${path.replaceAll("/", "_")}`;
              if (target in state.files) throw "File exists";
              state.files[target] = state.files[source];
              delete state.files[source];
              return null;
            }
            if (cmd === "write_asset") {
              const bytes = a as unknown as Uint8Array;
              const end = bytes.indexOf(10);
              const { path } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
              await new Promise((resolve) => setTimeout(resolve, delay));
              if (path in state.files) throw "File exists";
              state.files[path] = new TextDecoder().decode(bytes.subarray(end + 1));
              return null;
            }
            if (cmd === "write_file") {
              await new Promise((resolve) => setTimeout(resolve, delay));
              if ((state.files[a.path] ?? null) !== a.expected) throw "conflict";
              state.files[a.path] = a.content;
              return (state.versions[a.path] = (state.versions[a.path] ?? 0) + 1);
            }
            return null;
          },
        },
      });
    },
    { files: original, delay },
  );
  await page.goto("/");
  await page.locator(".bar").first().waitFor();
  await page.keyboard.press("Control+k");
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
}

const files = (page: Page) => page.evaluate(() => (window as any).state.files as Record<string, string>);
const block = (page: Page, text: string) => page.locator(".block .content", { hasText: text });
const editor = (page: Page) => page.locator("textarea");

/** Waits for the page to be saved as `expected`, and checks that no other file changed. */
async function saved(page: Page, expected: string) {
  await expect.poll(async () => (await files(page))["pages/Test.md"]).toBe(expected);
  expect(await files(page)).toEqual({ ...original, "pages/Test.md": expected });
}

for (const delay of [0, 300]) {
  test.describe(`with ${delay} ms writes`, () => {
    test("opening and closing blocks writes nothing", async ({ page }) => {
      await open(page, delay);
      for (const text of ["first", "child", "code", "last"]) {
        await block(page, text).click();
        await editor(page).press("Escape");
      }
      await page.waitForTimeout(1500);
      expect(await files(page)).toEqual(original);
    });

    test("saves when leaving a block", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type(" edited");
      await editor(page).press("Escape");
      await saved(page, page1.replace("second", "second edited"));
    });

    test("saves as soon as the app is hidden", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type(" edited");
      const started = Date.now();
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await saved(page, page1.replace("second", "second edited"));
      expect(Date.now() - started).toBeLessThan(delay + 400);
    });

    test("closing the window waits for the text to be saved", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type(" edited");
      await page.evaluate(() => (window as any).close());
      // What was on disk at the moment the window was destroyed.
      const closed = await page.evaluate(() => (window as any).state.closed);
      expect(closed["pages/Test.md"]).toBe(page1.replace("second", "second edited"));
    });

    test("autosaves while typing, without repeating text", async ({ page }) => {
      await open(page, delay);
      await block(page, "last").click();
      await page.keyboard.type(" one");
      await page.waitForTimeout(1100);
      await page.keyboard.type(" two");
      await saved(page, page1.replace("last", "last one two"));
    });

    test("Enter while an autosave is running", async ({ page }) => {
      await open(page, delay);
      await block(page, "last").click();
      await page.keyboard.type("!");
      await page.waitForTimeout(1050);
      await page.keyboard.press("Enter");
      await expect(editor(page)).toHaveValue("");
      await page.keyboard.type("new");
      await saved(page, page1.replace("last\n", "last!\n- new\n"));
      await expect(page.locator(".error")).toHaveCount(0);
    });

    test("Tab, Shift+Tab and Backspace", async ({ page }) => {
      await open(page, delay);
      await block(page, "last").click();
      await page.keyboard.press("Tab");
      await saved(page, page1.replace("- last", "\t- last"));
      await page.keyboard.press("Shift+Tab");
      await saved(page, page1);
      await page.keyboard.press("Enter");
      await expect(editor(page)).toHaveValue("");
      await page.keyboard.press("Backspace");
      await expect(editor(page)).toHaveValue("last");
      await saved(page, page1);
    });

    test("Tab and Enter inside code edit the code", async ({ page }) => {
      await open(page, delay);
      await block(page, "code").click();
      await editor(page).evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(8, 8));
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.waitForTimeout(600);
      await page.keyboard.type("more");
      await saved(page, page1.replace("  code\n", "  code\n    more\n"));
      await page.keyboard.press("Shift+Tab");
      await saved(page, page1.replace("  code\n", "  code\n  more\n"));
      await expect(page.locator(".error")).toHaveCount(0);
    });

    test("moving to another block saves the first", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type("A");
      await block(page, "last").click();
      await page.keyboard.type("B");
      await editor(page).press("Escape");
      await saved(page, page1.replace("second", "secondA").replace("last", "lastB"));
    });
  });
}

for (const delay of [0, 300]) {
  test.describe(`tasks with ${delay} ms writes`, () => {
    const chores = original["pages/Chores.md"];
    const box = (page: Page, text: string) => block(page, text).getByRole("checkbox");
    const savedChores = (page: Page, expected: string) =>
      expect.poll(async () => (await files(page))["pages/Chores.md"]).toBe(expected);

    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 11, 31, 12));
      await open(page, delay, "Chores");
    });

    test("checking off, unchecking and switching markers", async ({ page }) => {
      await box(page, "water").click();
      await savedChores(page, chores.replace("TODO water", "DONE water"));
      await expect(box(page, "water")).toBeChecked();
      await box(page, "water").click();
      await savedChores(page, chores.replace("TODO water", "LATER water"));
      await block(page, "weed").getByRole("button", { name: "LATER" }).click();
      const started = "NOW weed\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 12:00:00]\n  :END:";
      await savedChores(page, chores.replace("TODO water", "LATER water").replace("LATER weed", started));
      await expect(editor(page)).toHaveCount(0);
      await expect(page.locator(".content", { hasText: "LOGBOOK" })).toHaveCount(0);
    });

    test("checking off a repeating task moves it on", async ({ page }) => {
      await box(page, "stretch").click();
      const moved =
        'SCHEDULED: <2027-01-01 Fri .+1d>\n  :LOGBOOK:\n  * State "DONE" from "TODO" [2026-12-31 Thu 12:00]\n  :END:';
      await savedChores(page, chores.replace("SCHEDULED: <2026-12-31 Thu .+1d>", moved));
      await expect(box(page, "stretch")).not.toBeChecked();
      await expect(block(page, "stretch")).toContainText("SCHEDULED: <2027-01-01 Fri .+1d>");
    });

    test("a checkbox leaves the block being edited open, and saves it", async ({ page }) => {
      await block(page, "notes").click();
      await page.keyboard.type(" kept");
      await box(page, "water").click();
      await savedChores(page, chores.replace("TODO water", "DONE water").replace("notes", "notes kept"));
      await expect(editor(page)).toHaveValue("notes kept");
      await expect(page.locator(".error")).toHaveCount(0);
    });

    test("Ctrl+Enter cycles the marker, and time is recorded on leaving", async ({ page }) => {
      await block(page, "notes").click();
      await page.keyboard.press("Control+Enter");
      await expect(editor(page)).toHaveValue("LATER notes");
      await page.keyboard.press("Control+Enter");
      await expect(editor(page)).toHaveValue("NOW notes");
      // Also after an autosave.
      await savedChores(page, chores.replace("notes", "NOW notes"));
      await editor(page).press("Escape");
      const clocked = "NOW notes\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 12:00:00]\n  :END:";
      await savedChores(page, chores.replace("notes", clocked));
      await expect(page.locator(".error")).toHaveCount(0);
    });

    test("a new task keeps its clock when Enter and Tab follow at once", async ({ page }) => {
      await block(page, "notes").click();
      await page.keyboard.press("Enter");
      await expect(editor(page)).toHaveValue("");
      await page.keyboard.type("DOING x");
      await page.keyboard.press("Tab");
      const clocked = "- notes\n\t- DOING x\n\t  :LOGBOOK:\n\t  CLOCK: [2026-12-31 Thu 12:00:00]\n\t  :END:\n";
      await savedChores(page, chores.replace("- notes\n", clocked));
      await page.keyboard.press("Enter");
      await expect(editor(page)).toHaveValue("");
      await savedChores(page, chores.replace("- notes\n", `${clocked}\t-\n`));
      await expect(page.locator(".error")).toHaveCount(0);
    });
  });
}

for (const delay of [0, 300]) {
  test.describe(`zoomed, with ${delay} ms writes`, () => {
    const zoom = (page: Page, text: string) => page.locator(".block", { hasText: text }).getByLabel("Zoom into block").first().click();
    const crumbs = (page: Page) => page.getByLabel("Breadcrumb");

    test("shows only the block, and keeps edits inside it", async ({ page }) => {
      await open(page, delay);
      await zoom(page, "second");
      await expect(page.locator(".block")).toHaveCount(2);
      await expect(crumbs(page)).toContainText("Test");
      await block(page, "second").click();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Alt+Shift+ArrowDown");
      await block(page, "child").click();
      await page.keyboard.press("Shift+Tab");
      await page.waitForTimeout(1000);
      expect(await files(page)).toEqual(original);
    });

    test("Enter on the viewed block adds a child", async ({ page }) => {
      await open(page, delay);
      await zoom(page, "last");
      await block(page, "last").click();
      await page.keyboard.type("!");
      await page.keyboard.press("Enter");
      await expect(editor(page)).toHaveValue("");
      await page.keyboard.type("new");
      await saved(page, page1.replace("last\n", "last!\n\t- new\n"));
      await expect(page.locator(".block")).toHaveCount(2);
    });

    test("zooming saves the text, and zooms out to the page", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type(" edited");
      await page.keyboard.press("Alt+ArrowRight");
      await expect(crumbs(page)).toBeVisible();
      await expect(editor(page)).toHaveValue("second edited");
      await page.keyboard.press("Alt+ArrowLeft");
      await expect(crumbs(page)).toHaveCount(0);
      await expect(editor(page)).toHaveValue("second edited");
      await saved(page, page1.replace("second", "second edited"));
    });
  });
}

for (const delay of [0, 300]) {
  test.describe(`history, with ${delay} ms writes`, () => {
    const back = (page: Page) => page.getByRole("button", { name: "Back", exact: true });
    const forward = (page: Page) => page.getByRole("button", { name: "Forward", exact: true });
    const title = (page: Page) => page.locator("h1.title");
    const crumbs = (page: Page) => page.getByLabel("Breadcrumb");
    const zoom = (page: Page, text: string) => page.locator(".block", { hasText: text }).getByLabel("Zoom into block").first().click();

    test("goes back and forward, with the buttons and the keys", async ({ page }) => {
      await open(page, delay);
      await zoom(page, "second");
      await expect(crumbs(page)).toBeVisible();
      await expect(forward(page)).toBeDisabled();
      await back(page).click();
      await expect(title(page)).toHaveText("Test");
      await expect(crumbs(page)).toHaveCount(0);
      await page.keyboard.press("Control+BracketRight");
      await expect(crumbs(page)).toBeVisible();
      await page.keyboard.press("Alt+ArrowLeft");
      await expect(crumbs(page)).toHaveCount(0);
      await page.keyboard.press("Control+BracketLeft");
      await expect(back(page)).toBeDisabled();
      expect(await files(page)).toEqual(original);
    });

    test("going back while typing saves the text", async ({ page }) => {
      await open(page, delay);
      await block(page, "second").click();
      await page.keyboard.type(" edited");
      await page.keyboard.press("Control+BracketLeft");
      await expect(title(page)).not.toHaveText(["Test"]);
      await saved(page, page1.replace("second", "second edited"));
    });

    test("passes over a deleted page", async ({ page }) => {
      await open(page, delay);
      await page.keyboard.press("Control+k");
      await page.keyboard.type("Other");
      await page.keyboard.press("Enter");
      await expect(title(page)).toHaveText("Other");
      await page.getByRole("button", { name: "More" }).click();
      await page.getByText("Delete page").click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(title(page)).not.toHaveText(["Other"]);
      await back(page).click();
      await expect(title(page)).toHaveText("Test");
    });
  });
}

test("the history buttons can be hidden", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByText("Settings", { exact: true }).click();
  await page.getByRole("switch", { name: "Back and forward buttons" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  await page.reload();
  await page.locator(".bar").first().waitFor();
  await expect(page.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
});

test("the window stays open if the text cannot be saved", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await page.keyboard.type(" edited");
  await page.evaluate(() => {
    (window as any).state.files["pages/Test.md"] = "- changed elsewhere\n";
    return (window as any).close();
  });
  expect(await page.evaluate(() => (window as any).state.closed)).toBeUndefined();
  await expect(page.locator(".error")).toContainText("second edited");
});

test("a change from elsewhere wins, and the typed text is shown", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  const synced = page1.replace("second", "synced");
  await page.evaluate((text) => ((window as any).state.files["pages/Test.md"] = text), synced);
  await page.keyboard.type(" mine");
  await editor(page).press("Escape");
  await expect(page.locator(".error")).toContainText("second mine");
  await saved(page, synced);
});

test("settings show which build is running", async ({ page }) => {
  await open(page);
  await openSettings(page);
  await expect(page.getByRole("dialog")).toContainText(/Version\s*dev \([0-9a-f]{7}\)/);
});

test("settings tabs stay inside the dialog on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  await openSettings(page);
  const dialog = (await page.getByRole("dialog", { name: "Settings" }).boundingBox())!;
  for (const tab of await page.getByRole("tab").all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(dialog.x + dialog.width);
  }
});

test("settings show the license", async ({ page }) => {
  await open(page);
  await openSettings(page);
  await page.getByRole("tab", { name: "About" }).click();
  await page.getByText("License (AGPL-3.0)").click();
  const license = page.getByRole("dialog").locator("pre").first();
  await expect(license).toBeVisible();
  await expect(license).toContainText("GNU AFFERO GENERAL PUBLIC LICENSE");
});

test("an accent color changes the palette and is remembered", async ({ page }) => {
  await open(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const classic = await background();
  await openSettings(page);
  await page.getByRole("radio", { name: "tomato" }).click();
  expect(await background()).not.toBe(classic);
  const chosen = await background();
  await page.reload();
  await page.locator(".bar").first().waitFor();
  expect(await background()).toBe(chosen);
  await openSettings(page);
  await page.getByRole("radio", { name: "Classic" }).click();
  expect(await background()).toBe(classic);
});

test("journal spacing is classic unless compact is chosen, and is remembered", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Home" }).click();
  const height = async () => (await page.locator("section").first().boundingBox())!.height;
  expect(await height()).toBeGreaterThanOrEqual(500);
  await openSettings(page);
  await page.getByRole("tab", { name: "Editor" }).click();
  await page.getByLabel("Journal spacing").selectOption("compact");
  expect(await height()).toBeLessThan(250);
  await page.reload();
  await page.locator(".bar").first().waitFor();
  expect(await height()).toBeLessThan(250);
});

test("code is highlighted, without its fences", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await editor(page).fill("~~~js");
  await page.keyboard.press("Enter");
  await page.keyboard.type('const a = "<b>";');
  await page.keyboard.press("Enter");
  await page.keyboard.type("~~~");
  await editor(page).press("Escape");
  const code = page.locator('pre[data-language="js"] code');
  await expect(code).toHaveText('const a = "<b>";');
  await expect(code.locator(".hljs-keyword")).toHaveText("const");
  await saved(page, page1.replace("- second", '- ~~~js\n  const a = "<b>";\n  ~~~'));
});

test("quotes are shown without their markers, and saved with them", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await editor(page).fill("> quoted [[Other]]");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("> > nested");
  await editor(page).press("Escape");
  const quote = page.locator(".content > blockquote");
  await expect(quote).toContainText("quoted Other");
  await expect(quote.locator("blockquote")).toHaveText("nested");
  await expect(quote).not.toContainText(">");
  await saved(page, page1.replace("- second", "- > quoted [[Other]]\n  > > nested"));
});

test("settings show the licenses of third parties", async ({ page }) => {
  await open(page);
  await openSettings(page);
  await page.getByRole("tab", { name: "About" }).click();
  await page.getByText("Third-party licenses").click();
  const notices = page.getByRole("dialog").locator("pre").last();
  await expect(notices).toContainText("SIL OPEN FONT LICENSE");
  await expect(notices).toContainText("tauri 2.");
});

test("search groups results, shows more of them and jumps to a block", async ({ page }) => {
  await open(page);
  const lines = Array.from({ length: 60 }, (_, i) => `- line ${i}\n`).join("");
  await page.evaluate((text) => ((window as any).state.files["pages/Long.md"] = text), lines);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.keyboard.press("Control+k");
  await page.keyboard.type("line");

  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog.getByRole("heading")).toHaveText(["Create", "Blocks"]);
  await expect(dialog.locator(".row")).toHaveCount(6);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Control+ArrowDown");
  await expect(dialog.locator(".row")).toHaveCount(61);
  await page.keyboard.press("Control+ArrowUp");
  await expect(dialog.locator(".row")).toHaveCount(6);
  await dialog.getByRole("button", { name: "Show more" }).click();
  await expect(dialog.locator("input")).toBeFocused();

  await page.keyboard.type(" 45");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("h1.title")).toHaveText("Long");
  const target = page.locator(".block", { hasText: "line 45" });
  await expect(target).toBeInViewport();
  const fading = () => target.evaluate((element) => element.getAnimations().length);
  expect(await fading()).toBe(1);
  await expect.poll(fading).toBe(0);
});

test("an empty search lists the pages opened last", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog.getByRole("heading")).toHaveText(["Recent"]);
  await expect(dialog.locator(".row")).toHaveText(["Test"]);
});

test("recent pages fill the height of the window", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await open(page);
  await page.evaluate(() =>
    localStorage.setItem("recent:/graph", JSON.stringify(Array.from({ length: 40 }, (_, i) => `Page ${i}`))),
  );
  await page.reload();
  await page.locator(".bar").first().waitFor();
  await page.keyboard.press("Control+k");

  const dialog = page.getByRole("dialog", { name: "Search" });
  const results = dialog.locator(".results");
  const overflow = () => results.evaluate((element) => element.scrollHeight - element.clientHeight);
  await expect.poll(overflow).toBeLessThanOrEqual(0);
  const small = await dialog.locator(".row").count();
  expect(small).toBeGreaterThan(5);
  const box = (await dialog.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(540);

  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(() => dialog.locator(".row").count()).toBeGreaterThan(small);
  await expect.poll(overflow).toBeLessThanOrEqual(0);
});

test("search offers to create a page that does not exist", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Brand new");
  await page.getByRole("button", { name: /Create page/ }).click();
  await expect(page.locator("h1.title")).toHaveText("Brand new");
});

for (const delay of [0, 300]) {
  test(`shortcuts edit and save with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "last").click();
    await editor(page).press("Control+b");
    await page.keyboard.type("bold");
    await editor(page).press("Alt+a");
    await page.keyboard.type("a ");
    await editor(page).press("Escape");
    await saved(page, page1.replace("- last\n", "- a last**bold**\n"));
  });
}

test("following a link saves the text first", async ({ page }) => {
  await open(page, 300);
  await block(page, "last").click();
  await page.keyboard.type(" [[Other]]");
  await editor(page).press("Control+o");
  await expect(page.locator("h1.title")).toHaveText("Other");
  await saved(page, page1.replace("- last\n", "- last [[Other]]\n"));
});

test("sequences work outside the editor only", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await page.keyboard.type(" tl");
  await expect(page.locator(".sidebar")).toBeVisible();
  await editor(page).press("Escape");
  await page.keyboard.press("t");
  await page.keyboard.press("l");
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.keyboard.press("t");
  await page.keyboard.press("s");
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
});

test("buttons and settings show their shortcuts", async ({ page }) => {
  await open(page);
  const toggle = page.getByRole("button", { name: "Toggle left sidebar" });
  await expect(toggle).toHaveAttribute("data-keys", "t l");
  await expect(toggle).not.toHaveAttribute("title");
  await toggle.hover();
  const tip = () =>
    toggle.evaluate((e) => {
      const style = getComputedStyle(e, "::after");
      return [style.visibility, style.fontFamily.includes("monospace")];
    });
  expect(await tip()).toEqual(["hidden", true]);
  await expect.poll(tip).toEqual(["visible", true]);
  await openSettings(page);
  await expect(page.locator(".settings .keys")).toHaveText(["t t", "c c"]);
});

test("syntax that is not rendered is shown as written", async ({ page }) => {
  await open(page);
  const text = "a $x^2$ b[^1] H_{2}O x^{2} <a@b.com> [1/3] [50%] {{video u}} {{embed [[Other]]}} @@html: <b>@@ end";
  await block(page, "last").click();
  await editor(page).fill(text);
  await editor(page).press("Escape");
  await expect(block(page, "end")).toHaveText(text);
});

test("images are shown at their size, enlarged on click, and missing ones are named", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (window as any).state.files["assets/a b.svg"] = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>';
  });
  await block(page, "last").click();
  await editor(page).fill("![one](../assets/a%20b.svg){:height 30, :width 60} ![two](../assets/none.png)");
  await editor(page).press("Escape");
  const image = page.getByRole("img", { name: "one" });
  await expect(image).toHaveJSProperty("naturalWidth", 40);
  await expect(image).toHaveCSS("width", "60px");
  await expect(page.getByText("Image not found: assets/none.png")).toBeVisible();
  await image.click();
  await expect(page.locator(".lightbox img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lightbox")).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
});

for (const recycle of [false, true]) {
  test(`deleting an image ${recycle ? "and its file" : "but not its file"}`, async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as any).state.files["assets/a.svg"] = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>';
    });
    await block(page, "last").click();
    await editor(page).fill("last ![one](../assets/a.svg)");
    await editor(page).press("Escape");
    const image = page.getByRole("img", { name: "one" });
    const box = (await image.boundingBox())!;
    const content = (await page.locator(".content", { has: image }).boundingBox())!;
    expect(Math.abs(box.x - content.x)).toBeLessThan(1);
    await image.hover();
    await page.getByRole("button", { name: "Delete image" }).click();
    const dialog = page.getByRole("dialog");
    if (recycle) await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect.poll(async () => (await files(page))["pages/Test.md"]).toBe(page1.replace("- last\n", "- last \n"));
    await expect.poll(async () => Object.keys(await files(page))).toContain(recycle ? "logseq/.recycle/assets_a.svg" : "assets/a.svg");
    await expect(editor(page)).toHaveCount(0);
  });
}

test("an image is copied as PNG", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await page.evaluate(() => {
    (window as any).state.files["assets/a.svg"] = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>';
  });
  await block(page, "last").click();
  await editor(page).fill("![one](../assets/a.svg)");
  await editor(page).press("Escape");
  await page.getByRole("img", { name: "one" }).hover();
  await page.getByRole("button", { name: "Copy image" }).click();
  await expect(page.getByTitle("Copied")).toBeVisible();
  expect(await page.evaluate(async () => (await navigator.clipboard.read())[0].types)).toEqual(["image/png"]);
  await expect(editor(page)).toHaveCount(0);
});

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>';

/** Opens the page with an image in its last block. */
async function withImage(page: Page, markdown = "last ![one](../assets/a.svg)") {
  await open(page);
  await page.evaluate((svg) => ((window as any).state.files["assets/a.svg"] = svg), svg);
  await block(page, "last").click();
  await editor(page).fill(markdown);
  await editor(page).press("Escape");
  return page.getByRole("img", { name: "one" });
}

test("an image can be shown in its folder", async ({ page }) => {
  const image = await withImage(page);
  await image.hover();
  await page.getByRole("button", { name: "Show in folder" }).click();
  expect(await page.evaluate(() => (window as any).state.opener)).toEqual(["reveal_item_in_dir", { paths: ["/graph/assets/a.svg"] }]);
  await expect(page.getByRole("button", { name: "Open in browser" })).toHaveCount(0);
});

test("the web view's menu only opens in text fields", async ({ page }) => {
  await open(page);
  // False when the menu was blocked.
  const allowed = (target: Locator) =>
    target.evaluate((element) => element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  expect(await allowed(page.getByRole("heading", { name: "Test" }))).toBe(false);
  await block(page, "last").click();
  expect(await allowed(editor(page))).toBe(true);
});

test.describe("on a touch screen", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 16)", hasTouch: true, isMobile: true });

  test("a long press on an image shows its buttons, until something else is tapped", async ({ page }) => {
    const image = await withImage(page);
    const remove = page.getByRole("button", { name: "Delete image" });
    await expect(remove).toBeHidden();
    await image.dispatchEvent("contextmenu");
    await expect(remove).toBeVisible();
    await expect(page.getByRole("button", { name: "Show in folder" })).toHaveCount(0);
    await page.getByRole("heading", { name: "Test" }).tap();
    await expect(remove).toBeHidden();
  });
});

test("the assets page is off until switched on, and deletes only unused files", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { state } = window as any;
    state.files["assets/used.svg"] = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"/>';
    state.files["assets/sub/notes.txt"] = "plain words";
    state.files["pages/Other.md"] = "- ![a](../assets/used.svg)\n";
    state.versions["pages/Other.md"] = 1;
    window.dispatchEvent(new Event("focus"));
  });
  const nav = page.getByRole("button", { name: "Assets", exact: true });
  await expect(nav).toHaveCount(0);
  await openSettings(page);
  await page.getByRole("tab", { name: "Features" }).click();
  await page.getByRole("switch", { name: "Assets" }).click();
  await expect.poll(async () => (await files(page))["logseq/config-plainseq.edn"]).toBe("{:feature/enable-assets? true}\n");
  expect((await files(page))["logseq/config.edn"]).toBeUndefined();
  await page.keyboard.press("Escape");
  await nav.click();

  const used = page.getByRole("listitem", { name: "used.svg" });
  const unused = page.getByRole("listitem", { name: "sub/notes.txt" });
  await expect(used.getByRole("img", { name: "assets/used.svg" })).toHaveJSProperty("naturalWidth", 20);
  await expect(used.getByRole("link", { name: "Other" })).toBeVisible();
  await expect(used.getByRole("button", { name: "Delete file" })).toBeDisabled();
  await expect(unused).toContainText("plain words");
  await page.getByRole("checkbox", { name: "Unused" }).check();
  await expect(used).toHaveCount(0);
  await unused.getByRole("button", { name: "Delete file" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(unused).toHaveCount(0);
  expect((await files(page))["logseq/.recycle/assets_sub_notes.txt"]).toBe("plain words");
});

test("journals can be switched off, changing only that in config.edn", async ({ page }) => {
  const config = ';; mine\n{:favorites [] ; keep\n :feature/enable-journals? true}\n';
  await open(page);
  await page.evaluate((config) => {
    const { state } = window as any;
    state.files["logseq/config.edn"] = config;
    window.dispatchEvent(new Event("focus"));
  }, config);
  await openSettings(page);
  await page.getByRole("tab", { name: "Features" }).click();
  await page.getByRole("switch", { name: "Journals" }).click();
  await expect
    .poll(async () => (await files(page))["logseq/config.edn"])
    .toBe(config.replace("journals? true", "journals? false"));
  await expect(page.locator(".nav.journals")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Default home page" }).fill("Other");
  await page.getByRole("textbox", { name: "Default home page" }).press("Enter");
  await expect.poll(async () => (await files(page))["logseq/config.edn"]).toContain(':default-home {:page "Other"}');
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "Other" })).toBeVisible();
});

test("the add button appends a block, and is hidden while the last one is empty", async ({ page }) => {
  await open(page);
  const add = page.getByRole("button", { name: "Add block" });
  const row = (await add.boundingBox())!;
  await add.click({ position: { x: row.width - 5, y: row.height / 2 } });
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue("");
  await expect(add).toBeHidden();
  await saved(page, `${page1}-\n`);
  await editor(page).press("Escape");
  await expect(editor(page)).toBeHidden();
  await expect(add).toBeHidden();
  await page.locator(".block .content").last().click();
  await page.keyboard.type("new");
  await editor(page).press("Escape");
  await expect(add).toBeVisible();
  await saved(page, `${page1}- new\n`);
});

/** Pastes or drops an image on an element, as the system would. */
const give = (page: Page, selector: string, type: "paste" | "drop") =>
  page.locator(selector).first().evaluate((element, type) => {
    const data = new DataTransfer();
    data.items.add(new File(["<svg/>"], "my photo.svg", { type: "image/svg+xml" }));
    const init = { bubbles: true, cancelable: true };
    element.dispatchEvent(
      type === "paste"
        ? new ClipboardEvent("paste", { ...init, clipboardData: data })
        : new DragEvent("drop", { ...init, dataTransfer: data }),
    );
  }, type);

const link = /!\[my_photo\.svg\]\(\.\.\/assets\/my_photo_\d+_0\.svg\)/.source;

/** The page is saved as `expected`, with `LINK` standing for the link, and the image with it. */
async function added(page: Page, expected: string) {
  const pattern = new RegExp(`^${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("LINK", link)}$`);
  await expect.poll(async () => (await files(page))["pages/Test.md"]).toMatch(pattern);
  const assets = Object.entries(await files(page)).filter(([path]) => path.startsWith("assets/"));
  expect(assets.map(([, content]) => content)).toEqual(["<svg/>"]);
}

for (const delay of [0, 300]) {
  test(`pasting an image saves it and links to it with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "second").click();
    await page.keyboard.type(" ");
    await give(page, "textarea", "paste");
    await added(page, page1.replace("second", "second LINK"));
  });

  test(`an image pasted just before leaving is not lost with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "second").click();
    await give(page, "textarea", "paste");
    await editor(page).press("Escape");
    await added(page, page1.replace("- second\n", delay ? "- second\n  LINK\n" : "- second LINK\n"));
  });
}

test("an image dropped on a block is added to it", async ({ page }) => {
  await open(page);
  await block(page, "second").waitFor();
  await give(page, ".block[data-index='1'] .content", "drop");
  await added(page, page1.replace("- second\n", "- second\n  LINK\n"));
});

/** Drags something from a web page onto an element. Returns whether the browser was kept from opening it. */
const dragIn = (page: Page, selector: string, types: Record<string, string>) =>
  page.locator(selector).first().evaluate((element, types) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(types)) data.setData(type, value);
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data });
    element.dispatchEvent(drop);
    return drop.defaultPrevented;
  }, types);

const webPhoto = {
  "text/uri-list": "https://example.com/page",
  "text/html": '<a href="https://example.com/page"><img src="https://example.com/a (1).png" alt="A [cat]"></a>',
};
const webLink = "![A cat](https://example.com/a%20%281%29.png)";

test("an image dragged from the web onto a block is linked", async ({ page }) => {
  await open(page);
  await block(page, "second").waitFor();
  expect(await dragIn(page, ".block[data-index='1'] .content", webPhoto)).toBe(true);
  await saved(page, page1.replace("- second\n", `- second\n  ${webLink}\n`));
});

test("an image dragged from the web into the editor is linked at the cursor", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await page.keyboard.type(" ");
  expect(await dragIn(page, "textarea", { "text/uri-list": "https://example.com/cat.png" })).toBe(true);
  await saved(page, page1.replace("second", "second ![cat.png](https://example.com/cat.png)"));
});

test("an address dropped beside the notes does not replace the app", async ({ page }) => {
  await open(page);
  await block(page, "second").waitFor();
  expect(await dragIn(page, "body", webPhoto)).toBe(true);
  expect(await dragIn(page, ".block[data-index='1'] .content", { "text/uri-list": "https://example.com/" })).toBe(true);
  expect((await files(page))["pages/Test.md"]).toBe(page1);
});

test.describe("on Android", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 16)", hasTouch: true });

  test("the toolbar indents and outdents the edited block", async ({ page }) => {
    await open(page);
    await block(page, "second").click();
    await page.keyboard.type("!");
    await page.getByRole("button", { name: "Indent" }).click();
    await saved(page, page1.replace("- second\n\t- child", "\t- second!\n\t\t- child"));
    await expect(editor(page)).toBeFocused();
    await page.getByRole("button", { name: "Outdent" }).click();
    await saved(page, page1.replace("second", "second!"));
  });

  test("the toolbar adds a chosen image at the cursor", async ({ page }) => {
    await open(page);
    await block(page, "second").click();
    await page.keyboard.type(" ");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add image" }).click();
    await (await chooser).setFiles({ name: "my photo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
    await added(page, page1.replace("second", "second LINK"));
  });
});

for (const delay of [0, 300]) {
  test(`links and tags are completed from the pages with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "last").click();
    await page.keyboard.type(" [[oth");
    await expect(page.getByRole("option").first()).toHaveText("Other");
    await page.keyboard.press("Enter");
    await page.keyboard.type(" #cho");
    await page.getByRole("option", { name: "Chores", exact: true }).click();
    await page.keyboard.type(" [[new");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await saved(page, page1.replace("last", "last [[Other]] #Chores [[new]]"));
  });
}

for (const delay of [0, 300]) {
  test(`collapsing and expanding saves only the property with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    const closed = page1.replace("- second\n", "- second\n  collapsed:: true\n");
    await page.getByRole("button", { name: "Collapse" }).click();
    await saved(page, closed);
    await expect(block(page, "child")).toHaveCount(0);
    await page.getByRole("button", { name: "Expand" }).click();
    await saved(page, page1);

    await block(page, "second").click();
    await page.keyboard.type(" edited");
    await page.keyboard.press("Control+ArrowUp");
    await saved(page, closed.replace("second", "second edited"));
    await page.keyboard.type("!");
    await page.keyboard.press("ArrowDown");
    await expect(editor(page)).toHaveValue(/code/);
    await saved(page, closed.replace("second", "second edited!"));
  });
}

test("a search result inside a collapsed block is shown without changing the file", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Collapse" }).click();
  await expect(block(page, "child")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("child");
  await page.locator(".search .row", { hasText: "child" }).last().click();
  await expect(block(page, "child")).toBeVisible();
  expect((await files(page))["pages/Test.md"]).toContain("collapsed:: true");
});

test("t o collapses and expands everything", async ({ page }) => {
  await open(page);
  await block(page, "child").waitFor();
  // Or the "t" typed into search would count towards the sequence.
  await page.waitForTimeout(1100);
  await page.keyboard.press("t");
  await page.keyboard.press("o");
  await saved(page, page1.replace("- second\n", "- second\n  collapsed:: true\n"));
  await page.keyboard.press("t");
  await page.keyboard.press("o");
  await saved(page, page1);
});

test("the add button does not reuse an empty block that is collapsed away", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const state = (window as any).state;
    state.files["pages/Test.md"] = "- a\n  collapsed:: true\n\t-\n";
    state.versions["pages/Test.md"] = 1;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(block(page, "a")).toHaveCount(1);
  await expect(page.locator(".block")).toHaveCount(1);
  await page.getByRole("button", { name: "Add block" }).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("new");
  await expect.poll(async () => (await files(page))["pages/Test.md"]).toBe("- a\n  collapsed:: true\n\t-\n- new\n");
});

test("tables are shown as tables", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await editor(page).fill("| Bed | Crop |\n|---|---|\n| North | **beans** |");
  await editor(page).press("Escape");
  await expect(page.getByRole("columnheader")).toHaveText(["Bed", "Crop"]);
  await expect(page.getByRole("cell")).toHaveText(["North", "beans"]);
});

test("lists inside a block are shown as lists", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await editor(page).fill("Shopping\n* compost\n* seeds\n  1. beans");
  await editor(page).press("Escape");
  await expect(page.locator(".content ul > li")).toHaveCount(2);
  await expect(page.locator(".content ul ol > li")).toHaveText("beans");
});

test("horizontal rules are drawn", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await editor(page).fill("above\n***\nbelow");
  await editor(page).press("Escape");
  await expect(page.locator(".content hr")).toHaveCount(1);
});

/** Pastes text into the editor. Returns whether the app took the paste over. */
const pasteText = (page: Page, text: string) =>
  editor(page).evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    return !element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  }, text);

for (const delay of [0, 300]) {
  test(`pasting an outline makes blocks with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "last").click();
    await page.keyboard.type("!");
    expect(await pasteText(page, "- x\n\t- y\n")).toBe(true);
    await saved(page, page1.replace("- last\n", "- last!\n- x\n\t- y\n"));
    await expect(editor(page)).toHaveValue("y");
  });
}

test("one line, and a paste with Ctrl+Shift+V, are left to the editor", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  expect(await pasteText(page, "one line")).toBe(false);
  // A real key press would also paste whatever is on the clipboard.
  await editor(page).dispatchEvent("keydown", { key: "V", ctrlKey: true, shiftKey: true });
  expect(await pasteText(page, "- x\n- y")).toBe(false);
});

/** Pastes a copy from a web page into the editor. */
const pasteHtml = (page: Page, html: string, text = "plain") =>
  editor(page).evaluate(
    (element, [html, text]) => {
      const data = new DataTransfer();
      data.setData("text/html", html);
      data.setData("text/plain", text);
      return !element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    },
    [html, text],
  );

const article = `<meta charset="utf-8">
  <h2><span style="font-weight: 700">Atrial <i>defect</i></span></h2>
  <p><b>Atrial septal defect </b>is a <a href="https://en.wikipedia.org/wiki/Heart_(organ)">heart</a> defect<sup><a href="https://en.wikipedia.org/wiki/ASD#cite_note-1">[1]</a></sup><sup>[<i><a href="https://en.wikipedia.org/wiki/Wikipedia:Citation_needed">citation needed&nbsp;</a></i>]</sup> of 2 m<sup>2</sup> of H<sub>2</sub>O, see <a href="https://en.wikipedia.org/wiki/ASD#Signs">[signs]</a>. <a href="mailto:a@example.com">Mail</a> <button>Show</button> <math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></p>
  <ul><li>One<ul><li><p><s>Two</s></p></li></ul></li><li>Three</li></ul>
  <figure><a href="https://example.com/file"><img src="//example.com/a (1).png" alt="A [heart]"></a><figcaption>Seen here</figcaption></figure>
  <table><caption>Kinds</caption><tbody><tr><th>Name</th><th>Share</th></tr><tr><td><b>Secundum</b> | usual</td><td><p>80%</p></td></tr></tbody></table>
  <blockquote><p>Quoted</p><p>twice</p></blockquote>
  <pre><code class="language-js">const a = 1;
- b</code></pre>`;

const converted = [
  "- ## Atrial *defect*",
  "- **Atrial septal defect** is a [heart](https://en.wikipedia.org/wiki/Heart_%28organ%29) defect [(1)](https://en.wikipedia.org/wiki/ASD#cite_note-1) [*[citation needed](https://en.wikipedia.org/wiki/Wikipedia:Citation_needed)*] of 2 m^{2} of H_{2}O, see [(signs)](https://en.wikipedia.org/wiki/ASD#Signs). [Mail](mailto:a@example.com) Show $x^2$",
  "- One",
  "\t- ~~Two~~",
  "- Three",
  "- ![A heart](https://example.com/a%20%281%29.png) [A heart](https://example.com/file)",
  "- Seen here",
  "- Kinds",
  "- | Name | Share |\n  |---|---|\n  | **Secundum** \\| usual | 80% |",
  "- > Quoted\n  > twice",
  "- ```js\n  const a = 1;\n  - b\n  ```",
].join("\n");

for (const delay of [0, 300]) {
  test(`a copy from a web page keeps its formatting with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "last").click();
    await page.keyboard.type("!");
    expect(await pasteHtml(page, article)).toBe(true);
    await saved(page, page1.replace("- last\n", `- last!\n${converted}\n`));
  });
}

test("formatted words are pasted at the cursor", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await page.keyboard.type(" ");
  expect(await pasteHtml(page, '<span style="font-weight: 700">bold </span><a href="https://example.com/">https://example.com/</a>')).toBe(true);
  await saved(page, page1.replace("last", "last **bold** https://example.com/"));
});

test("a space the app's engine drops after a link is put back", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await page.keyboard.type(" ");
  const html = '<span>early<span> </span></span><a href="https://example.com/">fetal</a><span>development, in</span><b>utero</b>';
  expect(await pasteHtml(page, html, "early fetal development, inutero")).toBe(true);
  await saved(page, page1.replace("last", "last early [fetal](https://example.com/) development, in**utero**"));
});

test("HTML without formatting, from a code editor or pasted with Ctrl+Shift+V is left to the editor", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  expect(await pasteHtml(page, "<p>one line</p>", "one line")).toBe(false);
  expect(await pasteHtml(page, '<div style="white-space: pre;"><span style="font-weight: bold">## a</span></div>', "## a")).toBe(false);
  await editor(page).dispatchEvent("keydown", { key: "V", ctrlKey: true, shiftKey: true });
  expect(await pasteHtml(page, "<b>x</b>", "x")).toBe(false);
});

test("an address pasted onto selected text makes a link of it", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await editor(page).evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(0, element.value.length));
  expect(await pasteText(page, "https://example.com/a_(b)")).toBe(true);
  await saved(page, page1.replace("- last", "- [last](https://example.com/a_%28b%29)"));
});

test("the underline of links can be switched off", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await editor(page).fill("https://example.com");
  await editor(page).press("Escape");
  const link = page.locator(".external-link");
  await expect(link).toHaveCSS("border-bottom-style", "solid");
  await openSettings(page);
  await page.getByRole("tab", { name: "Editor" }).click();
  await page.getByRole("switch", { name: "Underline links" }).click();
  await expect(link).toHaveCSS("border-bottom-style", "none");
  await expect.poll(async () => (await files(page))["logseq/config-plainseq.edn"]).toContain(":ui/underline-links? false");
});

/** The text of the selected blocks, by their first line. */
const selected = (page: Page) => page.locator(".block.selected .content > p:first-child");
const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};

for (const delay of [0, 300]) {
  test(`Ctrl+A climbs from the text to the block, its parent and everything with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "child").click();
    await page.keyboard.type("!");
    await press(page, "Control+a");
    await expect(editor(page)).toBeFocused();
    await press(page, "Control+a");
    await expect(selected(page)).toHaveText(["child!"]);
    await press(page, "Control+a");
    await expect(selected(page)).toHaveText(["second", "child!"]);
    await press(page, "Control+a");
    await expect(page.locator(".block.selected")).toHaveCount(5);
    await press(page, "Escape");
    await expect(page.locator(".block.selected")).toHaveCount(0);
    await saved(page, page1.replace("child", "child!"));
  });
}

test("blocks are selected with Escape, the arrows and the mouse", async ({ page }) => {
  await open(page);
  await block(page, "first").click();
  await press(page, "Escape");
  await expect(selected(page)).toHaveText(["first"]);
  await press(page, "Shift+ArrowDown");
  await expect(selected(page)).toHaveText(["first", "second", "child"]);
  await press(page, "Shift+ArrowUp", "ArrowDown", "Enter");
  await expect(editor(page)).toHaveValue("second");
  await press(page, "Shift+ArrowUp");
  await expect(selected(page)).toHaveText(["second", "child"]);
  await block(page, "last").click({ modifiers: ["Shift"] });
  await expect(page.locator(".block.selected")).toHaveCount(4);
  await block(page, "first").hover();
  await page.mouse.down();
  await block(page, "child").hover();
  await page.mouse.up();
  await expect(selected(page)).toHaveText(["first", "second", "child"]);
  await expect(editor(page)).toHaveCount(0);
  await page.locator("h1").click();
  await expect(page.locator(".block.selected")).toHaveCount(0);
  expect(await files(page)).toEqual(original);
});

for (const delay of [0, 300]) {
  test(`selected blocks are deleted together, and can be brought back with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "second").click();
    await page.keyboard.type("!");
    await press(page, "Escape", "Delete");
    await saved(page, page1.replace("- second\n\t- child\n", ""));
    await expect(page.getByRole("status")).toContainText("Deleted 2 blocks");
    await expect(selected(page)).toHaveText(["first"]);
    await page.getByRole("button", { name: "Undo" }).click();
    await saved(page, page1.replace("second", "second!"));
  });
}

test("undo leaves a page alone that has changed since", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await press(page, "Escape", "Backspace");
  await saved(page, page1.replace("- last\n", ""));
  await block(page, "first").click();
  await page.keyboard.type("!");
  await press(page, "Escape");
  await expect.poll(async () => (await files(page))["pages/Test.md"]).toContain("first!");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".error")).toContainText("changed since");
  expect((await files(page))["pages/Test.md"]).not.toContain("last");
});

test.describe("with the clipboard", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("selected blocks are copied and cut as an outline", async ({ page }) => {
    await open(page);
    await block(page, "second").click();
    await press(page, "Escape", "Control+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("- second\n\t- child");
    await press(page, "ArrowUp", "Control+x");
    await saved(page, page1.replace("- first\n  id:: 1\n", ""));
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("- first");
  });
});

for (const delay of [0, 300]) {
  test(`Tab and Shift+Tab move the selected blocks together with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "second").click();
    await press(page, "Escape", "Shift+ArrowDown", "Tab");
    const indented = page1.replace("- second\n\t- child\n- ```\n  code\n  ```\n", "\t- second\n\t\t- child\n\t- ```\n\t  code\n\t  ```\n");
    await saved(page, indented);
    await press(page, "Shift+Tab");
    await saved(page, page1);
  });
}

for (const delay of [0, 300]) {
  test(`blocks move up and down, edited or selected, with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    const first = "- first\n  id:: 1\n";
    const second = "- second\n\t- child\n";
    await block(page, "second").click();
    await press(page, "Alt+Shift+ArrowUp");
    await saved(page, page1.replace(first + second, second + first));
    await expect(editor(page)).toHaveValue("second");
    await expect(editor(page)).toBeFocused();
    await press(page, "Escape", "Alt+Shift+ArrowDown");
    await saved(page, page1);
    await expect(selected(page)).toHaveText(["second", "child"]);
  });
}

test.describe("on a touch screen", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 16)", hasTouch: true });

  /** Holds a finger on a block. */
  const hold = async (page: Page, text: string) => {
    const box = (await block(page, text).boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    const point = { x: box.x + 5, y: box.y + box.height / 2 };
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.waitForTimeout(700);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  test("a long press on a picture is left to the picture", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as any).state.files["assets/a.svg"] = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>';
    });
    await block(page, "last").tap();
    await editor(page).fill("![pic](../assets/a.svg)");
    await press(page, "Escape", "Escape");
    const box = (await page.getByRole("img", { name: "pic" }).boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 20, y: box.y + 20 }] });
    await page.waitForTimeout(700);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".block.selected")).toHaveCount(0);
  });

  test("a long press selects a block, a tap more, and the buttons act on them", async ({ page }) => {
    await open(page);
    await hold(page, "first");
    await expect(selected(page)).toHaveText(["first"]);
    await block(page, "second").tap();
    await expect(selected(page)).toHaveText(["first", "second", "child"]);
    await expect(editor(page)).toHaveCount(0);
    await block(page, "first").tap();
    await page.getByRole("button", { name: "Move down" }).tap();
    const moved = page1.replace("- first\n  id:: 1\n- second\n\t- child\n", "- second\n\t- child\n- first\n  id:: 1\n");
    await saved(page, moved);
    await page.getByRole("button", { name: "Delete", exact: true }).tap();
    await saved(page, page1.replace("- first\n  id:: 1\n", ""));
    await page.getByRole("button", { name: "Done" }).tap();
    await expect(page.locator(".block.selected")).toHaveCount(0);
    await block(page, "last").tap();
    await expect(editor(page)).toHaveValue("last");
  });
});

test("the collapse arrow only shows while hovering, left of the bullet", async ({ page }) => {
  await open(page);
  const arrow = page.getByRole("button", { name: "Collapse" });
  await expect(arrow).toHaveCSS("opacity", "0");
  // Left of the arrow is enough.
  const row = (await page.locator(".block[data-index='1']").boundingBox())!;
  await page.mouse.move(row.x - 25, row.y + row.height / 2);
  await expect(arrow).toHaveCSS("opacity", "0.4");
  await page.mouse.move(0, 0);
  await expect(arrow).toHaveCSS("opacity", "0");
  await block(page, "second").hover();
  await expect(arrow).toHaveCSS("opacity", "0.4");
  await arrow.click();
  await block(page, "last").hover();
  await expect(page.getByRole("button", { name: "Expand" })).toHaveCSS("opacity", "0");
});

test.describe("on a phone", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 16) Mobile", hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });

  test("the collapse arrow is always there, at the right of the row", async ({ page }) => {
    await open(page);
    const arrow = page.getByRole("button", { name: "Collapse" });
    await expect(arrow).toHaveCSS("opacity", "0.2");
    const text = (await block(page, "second").boundingBox())!;
    expect((await arrow.boundingBox())!.x).toBeGreaterThanOrEqual(text.x + text.width - 1);
    await arrow.tap();
    await expect(block(page, "child")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand" }).locator("svg")).toHaveCSS("rotate", "180deg");
  });
});

for (const delay of [0, 300]) {
  test(`id and collapsed are not in the editor, and stay in the file with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "first").click();
    await expect(editor(page)).toHaveValue("first");
    await page.keyboard.type(" one");
    await saved(page, page1.replace("first", "first one"));
    await page.keyboard.type(" two");
    await press(page, "Enter");
    await expect(editor(page)).toHaveValue("");
    await page.keyboard.type("new");
    await press(page, "Escape");
    const split = page1.replace("- first\n  id:: 1\n", "- first one two\n  id:: 1\n- new\n");
    await saved(page, split);
    await page.getByRole("button", { name: "Collapse" }).click();
    await block(page, "second").click();
    await expect(editor(page)).toHaveValue("second");
    await press(page, "Escape");
    await saved(page, split.replace("- second\n", "- second\n  collapsed:: true\n"));
    await page.keyboard.press("Control+k");
    await page.keyboard.type("second");
    await expect(page.locator(".search")).not.toContainText("collapsed::");
  });
}

test("the arrows edit the first or last of the selected blocks", async ({ page }) => {
  await open(page);
  await block(page, "first").click();
  await press(page, "Escape", "Shift+ArrowDown", "ArrowRight");
  // The child is selected along with its parent.
  await expect(editor(page)).toHaveValue("child");
  expect(await editor(page).evaluate((e: HTMLTextAreaElement) => e.selectionStart)).toBe(5);
  await press(page, "Escape", "Shift+ArrowUp", "ArrowLeft");
  await expect(editor(page)).toHaveValue("second");
  expect(await editor(page).evaluate((e: HTMLTextAreaElement) => e.selectionStart)).toBe(0);
});

for (const delay of [0, 300]) {
  test(`Backspace and Delete join blocks with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "second").click();
    await press(page, "Home", "Backspace");
    await expect(editor(page)).toHaveValue("firstsecond");
    await page.keyboard.type("+");
    await press(page, "Escape");
    const joined = page1.replace("- first\n  id:: 1\n- second\n", "- first+second\n  id:: 1\n");
    await saved(page, joined);
    // The child is next, and comes up into its parent.
    await block(page, "first+second").click();
    await press(page, "End", "Delete");
    await expect(editor(page)).toHaveValue("first+secondchild");
    await press(page, "Escape");
    await saved(page, joined.replace("- first+second\n  id:: 1\n\t- child\n", "- first+secondchild\n  id:: 1\n"));
  });
}

test("the highlight of a selected parent covers the room left of its children", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await press(page, "Escape");
  const child = page.locator(".block.selected", { hasText: "child" });
  await expect(child).toHaveCSS("--outdent", "1");
  await expect(page.locator(".block.selected", { hasText: "second" })).toHaveCSS("--outdent", "0");
});

for (const delay of [0, 300]) {
  test(`renames a page and the links to it with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    // Typed and then left at once, so that its save is still under way.
    await block(page, "last").click();
    await page.keyboard.type("!");
    await page.getByRole("heading", { name: "Test" }).click();
    await page.getByRole("textbox", { name: "Page name" }).fill("Renamed");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Renamed" })).toBeVisible();
    await expect.poll(async () => (await files(page))["pages/Renamed.md"]).toBe(page1.replace("title:: Test", "title:: Renamed").replace("- last", "- last!"));
    const after = await files(page);
    expect(after["pages/Test.md"]).toBeUndefined();
    expect(after["pages/Other.md"]).toBe("- untouched [[Renamed]]\n");
  });
}

test("adds a page to the favorites and takes it out again", async ({ page }) => {
  await open(page);
  const favorite = page.locator(".nav-section", { hasText: "Favorites" }).getByRole("button", { name: "Test" });
  await pageAction(page, "Add to Favorites");
  await expect.poll(async () => (await files(page))["logseq/config.edn"]).toBe('{:favorites ["Test"]}\n');
  await pageAction(page, "Unfavorite page");
  await expect.poll(async () => (await files(page))["logseq/config.edn"]).toBe("{:favorites []}\n");
  await press(page, "Control+Shift+F");
  await expect.poll(async () => (await files(page))["logseq/config.edn"]).toBe('{:favorites ["Test"]}\n');
  await page.getByRole("button", { name: "Favorites" }).click();
  await expect(favorite).toBeVisible();
});

test("shows a page's file in its folder", async ({ page }) => {
  await open(page);
  const opened = () => page.evaluate(() => (window as any).state.opener);
  const shown = ["reveal_item_in_dir", { paths: ["/graph/pages/Test.md"] }];
  await pageAction(page, "Open in directory");
  await expect.poll(opened).toEqual(shown);
  await page.evaluate(() => delete (window as any).state.opener);
  await press(page, "Control+d", "Control+i");
  await expect.poll(opened).toEqual(shown);
});

test("deletes a page into the recycle folder", async ({ page }) => {
  await open(page);
  await pageAction(page, "Delete page");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await pageAction(page, "Delete page");
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Test" })).toHaveCount(0);
  const after = await files(page);
  expect(after["pages/Test.md"]).toBeUndefined();
  expect(after["logseq/.recycle/pages_Test.md"]).toBe(page1);
});

test("brackets come in pairs, and Backspace removes both", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await page.keyboard.type(" (");
  await expect(editor(page)).toHaveValue("last ()");
  await press(page, "Backspace");
  await expect(editor(page)).toHaveValue("last ");
  await page.keyboard.type("[[Oth");
  await expect(editor(page)).toHaveValue("last [[Oth]]");
  await press(page, "Enter");
  await expect(editor(page)).toHaveValue("last [[Other]]");
  await page.keyboard.type(" `x`.");
  await expect(editor(page)).toHaveValue("last [[Other]] `x`.");
  await press(page, "Escape");
  await saved(page, page1.replace("- last", "- last [[Other]] `x`."));
});

test("three backticks make a code block to write in", async ({ page }) => {
  await open(page);
  await block(page, "second").click();
  await editor(page).fill("");
  await page.keyboard.type("```js");
  await press(page, "Enter");
  await page.keyboard.type("a(`b`)");
  await expect(editor(page)).toHaveValue("```js\na(`b`)\n```");
  await press(page, "Escape");
  await saved(page, page1.replace("- second", "- ```js\n  a(`b`)\n  ```"));
});

test("a rename that could not update a file says how to finish it", async ({ page }) => {
  await open(page);
  // Changed elsewhere as the rename reaches it.
  await page.evaluate(() => {
    const { state } = window as any;
    const invoke = (window as any).__TAURI_INTERNALS__.invoke;
    let raced = false;
    (window as any).__TAURI_INTERNALS__.invoke = (cmd: string, args: any) => {
      if (cmd === "write_file" && args.path === "pages/Other.md" && !raced) {
        raced = true;
        state.files[args.path] = "- changed [[Test]]\n";
        state.versions[args.path] = 9;
      }
      return invoke(cmd, args);
    };
  });
  const rename = async (to: string) => {
    await page.locator("h1.title").click();
    await page.getByRole("textbox", { name: "Page name" }).fill(to);
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
  };
  await rename("Renamed");
  await expect(page.locator(".error")).toContainText("open “Test” and rename it to “Renamed” again");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Test");
  await page.keyboard.press("Enter");
  await page.locator("h1.title", { hasText: "Test" }).click();
  await page.getByRole("textbox", { name: "Page name" }).fill("Renamed");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("already exists");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect.poll(async () => (await files(page))["pages/Other.md"]).toBe("- changed [[Renamed]]\n");
});

test.describe("at midnight", () => {
  const entries = (page: Page) => page.locator("section h1");

  async function journals(page: Page) {
    await page.clock.install({ time: new Date(2027, 0, 1, 23, 59, 50) });
    await open(page);
    await page.getByRole("button", { name: "Home" }).click();
    await expect(entries(page)).toHaveText(["Jan 1st, 2027", "Jan 1st, 2026"]);
  }

  test("the new day appears, without creating a file", async ({ page }) => {
    await journals(page);
    await page.clock.runFor("00:20");
    await expect(entries(page)).toHaveText(["Jan 2nd, 2027", "Jan 1st, 2026"]);
    expect(await files(page)).toEqual(original);
  });

  test("typing in the old day's new entry carries on across midnight", async ({ page }) => {
    await journals(page);
    await page.locator("section").first().locator(".block").click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("late");
    await page.clock.runFor("00:20");
    await expect(entries(page)).toHaveText(["Jan 2nd, 2027", "Jan 1st, 2027", "Jan 1st, 2026"]);
    await page.keyboard.type(" night");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await files(page))["journals/2027_01_01.md"]).toContain("late night");
    expect((await files(page))["journals/2027_01_02.md"]).toBeUndefined();
  });

  test("an editor in an older entry stays open", async ({ page }) => {
    await journals(page);
    await block(page, "old day").click();
    await page.clock.runFor("00:20");
    await expect(entries(page)).toHaveText(["Jan 2nd, 2027", "Jan 1st, 2026"]);
    await expect(editor(page)).toHaveValue("old day");
  });
});

test("a file that cannot be read is named", async ({ page }) => {
  await open(page);
  await expect(page.locator(".unreadable")).toHaveCount(0);
  await page.evaluate(() => {
    const { state } = window as any;
    const invoke = (window as any).__TAURI_INTERNALS__.invoke;
    (window as any).__TAURI_INTERNALS__.invoke = (cmd: string, args: any) =>
      cmd === "read_file" && args.path === "pages/Other.md" ? Promise.reject("denied") : invoke(cmd, args);
    state.versions["pages/Other.md"] = 5;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".unreadable")).toContainText("Could not read pages/Other.md");
});

for (const delay of [0, 300]) {
  test(`Backspace keeps an empty block that references may point to with ${delay} ms writes`, async ({ page }) => {
    await open(page, delay);
    await block(page, "first").click();
    await editor(page).fill("");
    await press(page, "Backspace");
    await expect(page.locator(".error")).toContainText("Not removed");
    await press(page, "Escape");
    await saved(page, page1.replace("- first\n  id:: 1\n", "- id:: 1\n"));
  });
}

test("a page being typed stays new after it is saved", async ({ page }) => {
  await open(page);
  await block(page, "last").click();
  await page.keyboard.type(" [[brandnew");
  await saved(page, page1.replace("- last", "- last [[brandnew]]"));
  await expect(page.getByRole("option")).toHaveText("New page: brandnew");
});

test("the issues page is opened from the settings, and leads to the block", async ({ page }) => {
  await open(page);
  const settings = async () => {
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Issues" }).click();
  };
  await switchOn(page, "Issues");
  await settings();
  await expect(page.getByText("No issues found.")).toBeVisible();
  await page.evaluate(() => {
    const { state } = window as any;
    state.files["pages/Twice.md"] = "- copy\n  id:: 1\n";
    window.dispatchEvent(new Event("focus"));
  });
  const found = page.getByRole("region", { name: "Repeated block ids" }).getByRole("button");
  await expect(found).toHaveCount(2);
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Issues" })).toHaveText("Issues (2)");
  await expect(page.locator(".issue-count")).toHaveCSS("color", "rgb(181, 137, 0)");
  await page.keyboard.press("Escape");
  await found.filter({ hasText: "pages/Twice.md" }).click();
  await expect(page.locator("h1.title")).toHaveText("Twice");
  await page.evaluate(() => ((window as any).state.files["assets/old.png"] = "x"));
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Issues" })).toHaveText("Issues (3)");
  await page.keyboard.press("Escape");
  await settings();
  const unused = page.getByRole("region", { name: "Unused assets" }).getByRole("button");
  await expect(unused).toHaveText("1 file that no page or journal refers to");
  await expect(unused).toBeDisabled();
  await switchOn(page, "Assets");
  await unused.click();
  await expect(page.getByRole("checkbox", { name: "Unused" })).toBeChecked();
});

test("conflict copies are grouped by their original, with a diff of each", async ({ page }) => {
  await open(page);
  await switchOn(page, "Issues");
  await page.evaluate(() => {
    const { state } = window as any;
    state.files["pages/Twice.md"] = "- same\n- old\n";
    state.files["pages/Twice.sync-conflict-20270101-120000-ABCDEFG.md"] = "- same\n- new\n";
    state.files["pages/Twice.sync-conflict-20261231-120000-ABCDEFG.md"] = "- same\n- old\n";
    window.dispatchEvent(new Event("focus"));
  });
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Issues" }).click();
  const group = page.getByRole("group", { name: "pages/Twice.md" });
  await expect(group.locator("summary")).toHaveText([/2027-01-01 12:00.*\+1 −1/, /2026-12-31 12:00.*identical/]);
  await group.locator("summary").first().click();
  await expect(group.locator(".removed")).toHaveText("− - old");
  await expect(group.locator(".added")).toHaveText("+ - new");
  await group.getByRole("button", { name: "pages/Twice.md" }).click();
  await expect(page.locator("h1.title")).toHaveText("Twice");
});

test("the three dots open a menu, which Escape and a click elsewhere close", async ({ page }) => {
  await open(page);
  const more = page.getByRole("button", { name: "More" });
  await more.click();
  await expect(page.getByRole("menuitem")).toHaveText(["Add to Favorites", "Delete page", "Open in directory", "Settings"]);
  await page.keyboard.press("Escape");
  await switchOn(page, "Issues");
  await more.click();
  await expect(page.getByRole("menuitem")).toHaveText(["Add to Favorites", "Delete page", "Open in directory", "Settings", "Issues"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await more.click();
  await page.locator("h1.title").click();
  await expect(page.getByRole("menu")).toBeHidden();
});
