import { devices, expect, test, type Page } from "@playwright/test";

// In-app updates, with a stand-in for the Android side.
test.use({ ...devices["Pixel 7"], channel: "chrome" });

async function open(page: Page, { allowed = false, on = false } = {}) {
  await page.addInitScript(
    ({ allowed, on }) => {
      const calls: string[] = [];
      const device = { allowed, calls };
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
          canInstall: () => device.allowed,
          allowInstall: () => calls.push("allow"),
          checkForUpdate: () => (calls.push("check"), answer("check", { version: "1.0.0-beta.2" })),
          downloadUpdate: (version: string) => (calls.push(`download ${version}`), answer("download", {})),
          installUpdate: () => calls.push("install"),
        },
      });
    },
    { allowed, on },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Add graph folder" }).click();
  await page.getByRole("button", { name: "Open this folder" }).click();
}

const calls = (page: Page) => page.evaluate(() => (window as never as { device: { calls: string[] } }).device.calls);

test("updates are off until turned on and allowed", async ({ page }) => {
  await open(page);
  await page.getByTitle("Settings").click();
  const toggle = page.getByRole("checkbox", { name: /In-app updates/ });
  await expect(toggle).not.toBeChecked();
  expect(await calls(page)).toEqual([]);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(await calls(page)).toEqual(["allow"]);
  await page.evaluate(() => {
    (window as never as { device: { allowed: boolean } }).device.allowed = true;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(toggle).toBeChecked();
});

test("a newer version is offered at start, downloaded and installed", async ({ page }) => {
  await open(page, { allowed: true, on: true });
  await page.getByRole("button", { name: "Update to 1.0.0-beta.2" }).click();
  await expect(page.getByRole("button", { name: "Install 1.0.0-beta.2" })).toBeVisible();
  expect(await calls(page)).toEqual(["check", "download 1.0.0-beta.2", "install"]);
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.locator(".update")).toHaveCount(0);
});

test("an app that stays open checks again after a day", async ({ page }) => {
  await page.clock.install();
  await open(page, { allowed: true, on: true });
  await page.clock.runFor("01:00");
  expect(await calls(page)).toEqual(["check"]);
  await page.clock.fastForward("23:00:00");
  await page.clock.runFor("02:00:00");
  expect(await calls(page)).toEqual(["check", "check"]);
});

test("nothing is checked without the permission", async ({ page }) => {
  await open(page, { on: true });
  await expect(page.getByTitle("Home")).toBeVisible();
  expect(await calls(page)).toEqual([]);
});
