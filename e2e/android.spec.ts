import { devices, expect, test, type Page } from "@playwright/test";

// The parts of the interface that differ on Android, with a stand-in for the device.
test.use({ ...devices["Pixel 7"], channel: "chrome" });

const storage = "/storage/emulated/0";
const folders: Record<string, string[]> = { [storage]: ["Download", "Sync"], [`${storage}/Sync`]: ["notes"] };

async function open(page: Page) {
  await page.addInitScript(
    ({ folders }) => {
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          transformCallback: () => 1,
          async invoke(cmd: string, a: { path: string }) {
            if (cmd === "list_dirs") return folders[a.path] ?? [];
            if (cmd === "list_files") return [];
            return null;
          },
        },
      });
    },
    { folders },
  );
  await page.goto("/");
}

async function addGraph(page: Page) {
  await page.getByRole("button", { name: "Add graph folder" }).click();
  for (const name of ["Sync", "notes"]) await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Open this folder" }).click();
}

test("a folder is chosen with the built-in browser", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Add graph folder" }).click();
  await page.getByRole("button", { name: "Sync", exact: true }).click();
  await expect(page.locator(".picker code")).toHaveText(`${storage}/Sync`);
  await page.getByRole("button", { name: "Up" }).click();
  await expect(page.locator(".picker code")).toHaveText(storage);
  await expect(page.getByRole("button", { name: "Up" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await addGraph(page);
  await page.getByRole("button", { name: "Toggle left sidebar" }).click();
  await expect(page.locator(".graph-menu")).toContainText("notes");
});

test("the folder browser is shown above the sidebar and the graph list", async ({ page }) => {
  await open(page);
  await addGraph(page);
  await page.getByRole("button", { name: "Toggle left sidebar" }).click();
  // Clicking fails if something else covers the button.
  for (const via of ["Add new graph", "All graphs"]) {
    await page.locator(".graph-menu > .nav").click();
    await page.getByRole("menuitem", { name: via }).click();
    if (via === "All graphs") await page.getByRole("button", { name: "Add new graph" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".picker")).toHaveCount(0);
  }
});

test("tapping beside the sidebar closes it and does nothing else", async ({ page }) => {
  await open(page);
  await addGraph(page);
  const title = (await page.locator("h1.title").first().boundingBox())!;
  await page.getByRole("button", { name: "Toggle left sidebar" }).click();
  await page.touchscreen.tap(page.viewportSize()!.width - 10, title.y + title.height / 2);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  // Tapping the title itself would have opened the page, which has no journal sections.
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await expect(page.locator("main section")).not.toHaveCount(0);
});

test("the sidebar starts closed, closes on navigation and offers no new window", async ({ page }) => {
  await open(page);
  await addGraph(page);
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.getByRole("button", { name: "Toggle left sidebar" }).click();
  await page.locator(".graph-menu > .nav").click();
  await expect(page.getByRole("menuitem", { name: "Add new graph" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New window" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Journals" }).click();
  await expect(page.locator(".sidebar")).toHaveCount(0);
});
