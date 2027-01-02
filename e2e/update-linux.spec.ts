import { expect, test, type Page } from "@playwright/test";

// In-app updates, with a stand-in for the desktop side.
async function open(page: Page, { error = "" } = {}) {
  await page.addInitScript((error) => {
    const calls: string[] = [];
    localStorage.setItem("updates", "true");
    Object.assign(window, {
      calls,
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
        transformCallback: () => 1,
        async invoke(cmd: string, args: { version?: string; label?: string }) {
          if (cmd === "plugin:app|version") return "1.0.0-beta.1";
          if (cmd === "can_update") return true;
          if (cmd === "check_update") return calls.push("check"), "1.0.0-beta.2";
          if (cmd === "download_update") {
            calls.push(`download ${args.version}`);
            if (error) throw error;
          }
          if (cmd === "restart_on_exit") calls.push("restart");
          if (cmd === "plugin:window|get_all_windows") return ["main", "graph-1"];
          if (cmd === "plugin:window|close") calls.push(`close ${args.label}`);
          return cmd.startsWith("list_") ? [] : null;
        },
      },
    });
  }, error);
  await page.goto("/");
}

const calls = (page: Page) => page.evaluate(() => (window as never as { calls: string[] }).calls);

test("an update is installed, and the app restarts only when asked", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("Plainseq 1.0.0-beta.2 is installed")).toBeVisible();
  expect(await calls(page)).toEqual(["check", "download 1.0.0-beta.2"]);
  await page.getByRole("button", { name: "Restart" }).click();
  // The window asked from closes last.
  await expect.poll(() => calls(page)).toEqual(["check", "download 1.0.0-beta.2", "restart", "close graph-1", "close main"]);
});

test("a download that is refused is reported", async ({ page }) => {
  await open(page, { error: "The download is not signed by Plainseq" });
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("The download is not signed by Plainseq")).toBeVisible();
});
