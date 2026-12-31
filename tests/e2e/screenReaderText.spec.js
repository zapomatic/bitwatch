import { expect, test } from "@playwright/test";

const helpText = {
  api: "Most users should use https://mempool.space (default) or http://10.21.21.26:3006 (umbrel)",
  mempoolUI: "Where Watch List address links open. Leave blank to use the API Endpoint (on Umbrel, this hostname on port 3006).",
  apiParallelLimit: "If you are using your own local mempool instance, you can increase this number to speed up address monitoring. If you are only watching a few addresses, you can also increase this when using public mempool.space API, but with a lot of addresses, you will hit rate limits and it will slow things down more.",
  apiDelay: "Delay between API requests to avoid rate limiting. Balances will be checked in a batch using the parallel limit and have this delay between queries. We will additionally backoff and retry if we get limited.",
  debugLogging: "Show detailed logs in the server console. These include your addresses and balances, so check them before sharing.",
  monitor: "Default monitoring settings for new addresses, extended keys, and descriptors",
};

const openApp = async (page, path = "/") => {
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") {
        ws.send(JSON.stringify({ ack: id, data: { websocketState: "CONNECTED", apiState: "GOOD" } }));
      }
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections: {} } }));
      }
      if (event === "getConfig") {
        ws.send(JSON.stringify({ ack: id, data: {} }));
      }
    });
  });
  await page.goto(path);
};

test("config fields describe themselves with their help text", async ({ page }) => {
  await openApp(page, "/config");
  await expect(page.getByTestId("config-api")).toBeVisible();

  for (const key of ["api", "mempoolUI", "apiParallelLimit", "apiDelay", "debugLogging"]) {
    await expect(page.getByTestId(`config-${key}`)).toHaveAccessibleDescription(helpText[key]);
  }
  await expect(page.getByRole("group", { name: "Default Monitor Settings" })).toHaveAccessibleDescription(helpText.monitor);
});

test("both switches expose their full visible label", async ({ page }) => {
  await openApp(page, "/config");
  await expect(page.getByTestId("config-debugLogging")).toHaveAccessibleName("Enable Debug Logging");
  await expect(page.getByTestId("config-update-all-addresses")).toHaveAccessibleName(
    "Update all saved addresses with these monitor settings"
  );
});

test("preset buttons announce the loaded preset", async ({ page }) => {
  await openApp(page, "/config");
  const status = page.getByTestId("config-preset-status");
  await expect(status).toBeEmpty();

  await page.getByTestId("use-local-node").click();
  await expect(status).toHaveText("Local node preset loaded. Save Configuration to apply.");

  await page.getByTestId("use-public-api").click();
  await expect(status).toHaveText("Public API preset loaded. Save Configuration to apply.");

  // Repeating the same preset must replace the announced text node
  await page.getByTestId("use-public-api").click();
  const before = await status.locator("span").elementHandle();
  await page.getByTestId("use-public-api").click();
  await expect(status).toHaveText("Public API preset loaded. Save Configuration to apply.");
  expect(await before.evaluate((el) => el.isConnected)).toBe(false);
});

test("status region sits outside the crystal panel", async ({ page }) => {
  await openApp(page, "/config");
  const inPanel = await page.getByTestId("config-preset-status").evaluate((el) => !!el.closest(".crystal-panel"));
  expect(inPanel).toBe(false);
});

test("page title follows the route", async ({ page }) => {
  await openApp(page, "/");
  await expect(page).toHaveTitle("Watch List — Bitwatch");

  await page.goto("/integrations");
  await expect(page).toHaveTitle("Integrations — Bitwatch");

  await page.goto("/config");
  await expect(page).toHaveTitle("Configuration — Bitwatch");

  await page.goto("/Config");
  await expect(page).toHaveTitle("Configuration — Bitwatch");

  await page.goto("/no-such-page");
  await expect(page).toHaveTitle("Page not found — Bitwatch");
});

test("Enter on Go to Watch List keeps focus in main", async ({ page }) => {
  await openApp(page, "/no-such-page");
  const home = page.getByRole("button", { name: "Go to Watch List" });
  await home.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("main")).toBeFocused();
});

test("header nav buttons have one name and no description, with a hover tooltip", async ({ page }) => {
  await openApp(page, "/");
  const nav = [
    ["watch-list-button", "Watch List"],
    ["integrations-button", "Integrations"],
    ["settings-button", "Settings"],
  ];
  for (const [testId, name] of nav) {
    const button = page.getByTestId(testId);
    await expect(button).toHaveAccessibleName(name);
    await expect(button).toHaveAccessibleDescription("");
    await button.hover();
    // Earlier tooltips may still be fading out, so match this one by name
    await expect(page.getByRole("tooltip", { name, exact: true })).toBeVisible();
  }
});
