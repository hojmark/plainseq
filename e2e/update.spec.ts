import { devices, expect, test, type Page } from "@playwright/test";

// In-app updates, with a stand-in for the Android side.
test.use({ ...devices["Pixel 7"], channel: "chrome" });

async function open(page: Page, { on = false, latest = "1.0.0-beta.2", error = "" } = {}) {
  await page.addInitScript(
    ({ on, latest, error }) => {
      const calls: string[] = [];
      // Lets a test publish another release before reloading.
      const release = () => localStorage.getItem("latest") ?? latest;
      const device = { calls };
      const answer = (step: string, detail: object) =>
        setTimeout(() => window.dispatchEvent(new CustomEvent(`update:${step}`, { detail })));
      if (on) localStorage.setItem("updates", "true");
      Object.assign(window, {
        device,
        isTauri: true,
        __TAURI_INTERNALS__: {
          transformCallback: () => 1,
          async invoke(cmd: string) {
            if (cmd === "plugin:app|version") return "1.0.0-beta.1";
            return cmd === "list_files" || cmd === "list_dirs" ? [] : null;
          },
        },
        PlainseqAndroid: {
          setBarColor() {},
          canUpdate: () => true,
          checkForUpdate: () => (calls.push("check"), answer("check", error ? { error } : { version: release() })),
          downloadUpdate: (version: string) => (calls.push(`download ${version}`), answer("download", {})),
          installUpdate: () => calls.push("install"),
        },
      });
    },
    { on, latest, error },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Add graph folder" }).click();
  await page.getByRole("button", { name: "Open this folder" }).click();
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
}

const calls = (page: Page) => page.evaluate(() => (window as never as { device: { calls: string[] } }).device.calls);

test("nothing is checked until turned on", async ({ page }) => {
  await open(page, { latest: "1.0.0-beta.1" });
  await openSettings(page);
  const toggle = page.getByRole("checkbox", { name: /Check GitHub daily/ });
  await expect(toggle).not.toBeChecked();
  expect(await calls(page)).toEqual([]);
  await toggle.check();
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByRole("img", { name: "Working" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check now" })).toBeDisabled();
  await expect(page.getByRole("img", { name: "Up to date" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check now" })).toBeEnabled();
  expect(await calls(page)).toEqual(["check"]);
});

test("a failed check is marked", async ({ page }) => {
  await open(page, { on: true, error: "GitHub answered 500" });
  await openSettings(page);
  await expect(page.getByRole("img", { name: "Failed" })).toBeVisible();
  await expect(page.getByText("GitHub answered 500")).toBeVisible();
});

test("a newer version is offered at start, downloaded and installed", async ({ page }) => {
  await open(page, { on: true });
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("Plainseq 1.0.0-beta.2 is ready to install")).toBeVisible();
  expect(await calls(page)).toEqual(["check", "download 1.0.0-beta.2", "install"]);
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.locator(".update")).toHaveCount(0);
});

test("an app that stays open checks again after a day", async ({ page }) => {
  await page.clock.install();
  await open(page, { on: true });
  await page.clock.runFor("01:00");
  expect(await calls(page)).toEqual(["check"]);
  await page.clock.fastForward("23:00:00");
  await page.clock.runFor("02:00:00");
  expect(await calls(page)).toEqual(["check", "check"]);
});

test("every launch checks, also when checked recently", async ({ page }) => {
  await open(page, { on: true });
  await expect(page.locator(".update")).toBeVisible();
  await page.reload();
  await expect(page.locator(".update")).toBeVisible();
  expect(await calls(page)).toEqual(["check"]);
});

test("Later hides a version for a day, also after a restart", async ({ page }) => {
  await page.clock.install();
  await open(page, { on: true });
  await page.clock.runFor("00:02");
  await page.getByRole("button", { name: "Later" }).click();
  await page.reload();
  await page.clock.runFor("00:02");
  expect(await calls(page)).toEqual(["check"]);
  await expect(page.locator(".update")).toHaveCount(0);
  await page.clock.fastForward("24:00:00");
  await page.clock.runFor("02:00:00");
  await expect(page.getByText("Plainseq 1.0.0-beta.2 is available")).toBeVisible();
});

test("a newer version is shown although the last one was postponed", async ({ page }) => {
  await open(page, { on: true });
  await page.getByRole("button", { name: "Later" }).click();
  await page.evaluate(() => localStorage.setItem("latest", "1.0.0-beta.3"));
  await page.reload();
  await expect(page.getByText("Plainseq 1.0.0-beta.3 is available")).toBeVisible();
});

test("checks go on after an update is downloaded but not installed", async ({ page }) => {
  await page.clock.install();
  await open(page, { on: true });
  await page.clock.runFor("00:02");
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await page.clock.runFor("00:02");
  await page.evaluate(() => localStorage.setItem("latest", "1.0.0-beta.3"));
  await page.clock.fastForward("24:00:00");
  await page.clock.runFor("02:00:00");
  await expect(page.getByText("Plainseq 1.0.0-beta.3 is available")).toBeVisible();
});

test("the notice stays above the editing toolbar", async ({ page }) => {
  await open(page, { on: true });
  await page.locator(".page main .block").click();
  const toolbar = (await page.locator(".toolbar").boundingBox())!;
  const notice = (await page.locator(".update").boundingBox())!;
  expect(notice.y + notice.height).toBeLessThanOrEqual(toolbar.y);
});
