import { expect, test, type Page } from "@playwright/test";

// Several graphs on the desktop, with a stand-in for the Rust side.
const first = "/home/me/logseq/notes";
const second = "/home/me/work/notes";
const third = "/home/me/a-folder-with-a-long-name/and-another-one-inside-it/recipes";

async function open(page: Page, graphs = [first, second, third]) {
  await page.addInitScript((graphs) => {
    // Only on the first load, so that a reload shows what the app has stored.
    if (!localStorage.getItem("graphs")) {
      localStorage.setItem("graphs", JSON.stringify(graphs));
      localStorage.setItem("graph-root", graphs[0]);
    }
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        transformCallback: () => 1,
        async invoke(cmd: string) {
          if (cmd === "plugin:dialog|open") return "/home/me/new";
          return cmd === "list_files" ? [] : null;
        },
      },
    });
  }, graphs);
  await page.goto("/");
}

const current = (page: Page) => page.locator(".graph-menu > .nav");
const dialog = (page: Page) => page.getByRole("dialog", { name: "All graphs" });
const row = (page: Page, root: string) => dialog(page).locator(".graph-row").filter({ hasText: root });

async function menu(page: Page, item: string) {
  await current(page).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

for (const width of [1280, 500]) {
  test(`all graphs are listed one below the other at width ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await open(page);
    // The sidebar starts closed on a narrow screen.
    if (width <= 640) await page.getByRole("button", { name: "Toggle left sidebar" }).click();
    await menu(page, "All graphs");
    const parts = [
      dialog(page).getByRole("heading", { name: "All graphs" }),
      ...(await dialog(page).locator(".graph-row").all()),
      dialog(page).getByRole("button", { name: "Add new graph" }),
    ];
    expect(parts).toHaveLength(5);
    const outer = (await dialog(page).boundingBox())!;
    let bottom = outer.y;
    for (const part of parts) {
      const box = (await part.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(bottom);
      expect(box.x).toBeGreaterThan(outer.x);
      expect(box.x + box.width).toBeLessThan(outer.x + outer.width);
      bottom = box.y + box.height;
    }
  });
}

test("the current mark, the buttons and the add button end at the same edge", async ({ page }) => {
  await open(page);
  await menu(page, "All graphs");
  const ends = [
    row(page, first).getByText("Current"),
    row(page, second).getByRole("button", { name: "Remove" }),
    dialog(page).getByRole("button", { name: "Add new graph" }),
  ].map(async (part) => {
    const box = (await part.boundingBox())!;
    return Math.round(box.x + box.width);
  });
  expect(new Set(await Promise.all(ends)).size).toBe(1);
});

test("graphs with the same folder name are told apart", async ({ page }) => {
  await open(page);
  await expect(current(page)).toHaveText("logseq/notes");
  await menu(page, "All graphs");
  await expect(dialog(page).locator("strong")).toHaveText(["logseq/notes", "work/notes", "recipes"]);
});

test("the graph menu switches graphs, and the choice is kept", async ({ page }) => {
  await open(page);
  await menu(page, "work/notes");
  await expect(current(page)).toHaveText("work/notes");
  await page.reload();
  await expect(current(page)).toHaveText("work/notes");
});

test("a graph is opened from the list", async ({ page }) => {
  await open(page);
  await menu(page, "All graphs");
  await expect(row(page, first)).toContainText("Current");
  await expect(row(page, first).getByRole("button")).toHaveCount(0);
  await row(page, third).getByRole("button", { name: "Open" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(current(page)).toHaveText("recipes");
});

test("a removed graph stays removed", async ({ page }) => {
  await open(page);
  await menu(page, "All graphs");
  await row(page, second).getByRole("button", { name: "Remove" }).click();
  await expect(dialog(page).locator("strong")).toHaveText(["notes", "recipes"]);
  await page.reload();
  await menu(page, "All graphs");
  await expect(dialog(page).locator("strong")).toHaveText(["notes", "recipes"]);
});

test("an added graph is opened and listed", async ({ page }) => {
  await open(page);
  await menu(page, "All graphs");
  await dialog(page).getByRole("button", { name: "Add new graph" }).click();
  await expect(current(page)).toHaveText("new");
  await menu(page, "All graphs");
  await expect(dialog(page).locator(".graph-row")).toHaveCount(4);
});

test("a graph that cannot be opened can be removed from the start screen", async ({ page }) => {
  await open(page, ["/home/me/gone", second]);
  await page.addInitScript(() => {
    const tauri = (window as never as { __TAURI_INTERNALS__: { invoke: (cmd: string, a: { root?: string }) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invoke = tauri.invoke;
    tauri.invoke = async (cmd, a) => {
      if (cmd === "list_files" && a.root === "/home/me/gone") throw "Not a folder: /home/me/gone";
      return invoke(cmd, a);
    };
  });
  await page.reload();
  await expect(page.getByText("Not a folder")).toBeVisible();
  const rows = page.locator(".welcome .graph-row");
  await rows.filter({ hasText: "gone" }).getByRole("button", { name: "Remove" }).click();
  await expect(rows.locator("strong")).toHaveText(["notes"]);
  await rows.getByRole("button", { name: "Open" }).click();
  await expect(current(page)).toHaveText("notes");
});
