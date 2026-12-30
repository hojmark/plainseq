import { expect, test, type Page } from "@playwright/test";

const original: Record<string, string> = {
  "journals/2026_01_01.md": "- old day\n",
  "pages/Test.md": "title:: Test\n\n- first\n  id:: 1\n- second\n\t- child\n- ```\n  code\n  ```\n- last\n",
  "pages/Other.md": "- untouched [[Test]]\n",
};
const page1 = original["pages/Test.md"];

/** Runs the app against a stand-in for the desktop side, holding the files in the page. */
async function open(page: Page, delay = 0) {
  await page.addInitScript(
    ({ files, delay }) => {
      const state = { files: { ...files } as Record<string, string>, versions: {} as Record<string, number> };
      Object.assign(window, { isTauri: true, state });
      localStorage.setItem("graph-root", "/graph");
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          transformCallback: () => 1,
          async invoke(cmd: string, a: { path: string; expected: string | null; content: string }) {
            if (cmd === "list_files")
              return Object.keys(state.files).map((path) => ({ path, mtime: state.versions[path] ?? 0 }));
            if (cmd === "read_file") return state.files[a.path];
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
  await page.locator(".sidebar").waitFor();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Test");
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
  await page.getByTitle("Settings").click();
  await expect(page.getByRole("dialog")).toContainText(/Version\s*dev \([0-9a-f]{7}\)/);
});

test("settings show the license", async ({ page }) => {
  await open(page);
  await page.getByTitle("Settings").click();
  await page.getByText("License (AGPL-3.0)").click();
  const license = page.getByRole("dialog").locator("pre");
  await expect(license).toBeVisible();
  await expect(license).toContainText("GNU AFFERO GENERAL PUBLIC LICENSE");
});

test("an accent color changes the palette and is remembered", async ({ page }) => {
  await open(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const classic = await background();
  await page.getByTitle("Settings").click();
  await page.getByRole("radio", { name: "tomato" }).click();
  expect(await background()).not.toBe(classic);
  const chosen = await background();
  await page.reload();
  await page.locator(".sidebar").waitFor();
  expect(await background()).toBe(chosen);
  await page.getByTitle("Settings").click();
  await page.getByRole("radio", { name: "logseq" }).click();
  expect(await background()).toBe(classic);
});

test("journal spacing is Logseq's unless compact is chosen, and is remembered", async ({ page }) => {
  await open(page);
  await page.getByTitle("Home").click();
  const height = async () => (await page.locator("section").first().boundingBox())!.height;
  expect(await height()).toBeGreaterThanOrEqual(500);
  await page.getByTitle("Settings").click();
  await page.getByLabel("Journal spacing").selectOption("compact");
  expect(await height()).toBeLessThan(250);
  await page.reload();
  await page.locator(".sidebar").waitFor();
  expect(await height()).toBeLessThan(250);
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
