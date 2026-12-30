import { expect, test } from "@playwright/test";

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };

const populated = {
  Savings: {
    addresses: [
      {
        address: "savings0",
        name: "Savings 0",
        actual: amounts,
        expect: amounts,
        monitor: {
          chain_in: "auto-accept",
          chain_out: "alert",
          mempool_in: "auto-accept",
          mempool_out: "alert",
        },
      },
    ],
  },
};

const empty = {
  Empty: { addresses: [], extendedKeys: [], descriptors: [] },
};

let socket;

const openApp = async (
  page,
  { collections = {}, apiState = "GOOD", holdState = false, path = "/", onRequest } = {}
) => {
  await page.routeWebSocket("**/ws", (ws) => {
    socket = ws;
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      onRequest?.(event, (data) => ws.send(JSON.stringify({ ack: id, data })));
      if (event === "client") {
        const data = { websocketState: "CONNECTED", apiState };
        ws.send(JSON.stringify({ ack: id, data }));
      }
      if (event === "requestState" && !holdState) {
        ws.send(JSON.stringify({ event: "updateState", data: { collections } }));
      }
    });
  });
  await page.goto(path);
};

test("empty Watch List shows guidance only after the first state arrives", async ({
  page,
}) => {
  await openApp(page, { holdState: true });
  await expect(page.getByRole("status", { name: "Bitwatch Socket status: CONNECTED" })).toBeVisible();
  await expect(page.getByText("No collections yet")).toHaveCount(0);

  socket.send(JSON.stringify({ event: "updateState", data: { collections: {} } }));
  await expect(page.getByText("No collections yet")).toBeVisible();
});

test("empty collection offers quick add actions when expanded", async ({ page }) => {
  await openApp(page, { collections: empty });
  await expect(page.getByTestId("Empty-name")).toBeVisible();
  await page.getByRole("button", { name: "Expand Empty collection" }).click();

  await expect(page.getByText("This collection has no addresses yet.")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  for (const suffix of ["add-address", "add-extended-key", "add-descriptor"]) {
    await expect(page.getByTestId(`Empty-empty-${suffix}`)).toBeInViewport({
      ratio: 1,
    });
  }

  await page.getByTestId("Empty-empty-add-address").click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("balance values have no bottom margin", async ({ page }) => {
  await openApp(page, { collections: populated });
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  const margins = await page
    .locator("span.crystal-text")
    .evaluateAll((els) => els.map((el) => window.getComputedStyle(el).marginBottom));
  expect(margins.length).toBeGreaterThan(0);
  for (const margin of margins) expect(margin).toBe("0px");
});

test("the display unit toggle switches balances between BTC and satoshis", async ({ page }) => {
  const balance = { chain_in: 150000, chain_out: 0, mempool_in: 0, mempool_out: 0 };
  await openApp(page, {
    collections: {
      Savings: {
        addresses: [{ ...populated.Savings.addresses[0], actual: balance, expect: balance }],
      },
    },
  });
  const cell = page.getByTestId("savings0-chain-in");
  const toggle = page.getByTestId("display-unit-toggle");
  await expect(cell).toHaveText(/₿$/);
  await expect(toggle).toHaveAccessibleName("Switch display unit to satoshis");

  await toggle.click();
  await expect(cell).toHaveText(/ sat$/);
  await expect(toggle).toHaveAccessibleName("Switch display unit to BTC");
  expect(await page.evaluate(() => window.localStorage.getItem("bitwatch_display_unit"))).toBe("false");

  await toggle.click();
  await expect(cell).toHaveText(/₿$/);
  expect(await page.evaluate(() => window.localStorage.getItem("bitwatch_display_unit"))).toBe("true");
});

test("API status matches the socket indicators", async ({ page }) => {
  await openApp(page, { collections: populated });
  const api = page.getByRole("status", { name: "API Status: GOOD, Queue (0)" });
  await expect(api).toHaveText("API: GOOD");

  const fontSize = (testId) =>
    page.getByTestId(testId).evaluate((el) => window.getComputedStyle(el).fontSize);
  expect(await fontSize("api-status")).toBe(await fontSize("bitwatch-socket-status"));
});

test("BACKOFF pulse computes a box-shadow", async ({ page }) => {
  await openApp(page, { collections: populated, apiState: "BACKOFF" });
  const api = page.getByRole("status", { name: "API Status: BACKOFF, Queue (0)" });
  await expect(api).toBeVisible();
  const dot = api.locator('[aria-hidden="true"]');
  await expect(dot).toHaveCSS("animation-name", "pulse");
  const shadow = await dot.evaluate((el) => window.getComputedStyle(el).boxShadow);
  expect(shadow).not.toBe("none");
});

test("notify dialog fits a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page, { collections: populated });
  await page.getByTestId("Savings-notify-button").click();
  const dialog = page.getByTestId("Savings-notify-dialog");
  await expect(dialog).toBeVisible();
  const overflow = await dialog
    .locator(".MuiDialogContent-root")
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// Summary rows show a check only when every address is verified. Pending and
// errored addresses show no check, and an unaccepted change shows the warning.
const changedAmounts = { chain_in: 1000, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const summaryAddress = (name, extra = {}) => ({ address: name, name, expect: amounts, ...extra });
const summaryScenarios = [
  { name: "a pending address", addresses: [summaryAddress("p0")], text: "queued...", checks: 0, warnings: 0 },
  { name: "an errored address", addresses: [summaryAddress("e0", { actual: amounts, error: true })], text: "—", checks: 0, warnings: 0 },
  { name: "verified balances", addresses: [summaryAddress("v0", { actual: amounts })], checks: 2, warnings: 0 },
  {
    name: "an unaccepted change and a pending address",
    addresses: [summaryAddress("c0", { actual: changedAmounts }), summaryAddress("p1")],
    text: "queued...",
    checks: 0,
    warnings: 1,
  },
  {
    name: "an unaccepted change and an errored address",
    addresses: [summaryAddress("c1", { actual: changedAmounts }), summaryAddress("e1", { actual: amounts, error: true })],
    text: "—",
    checks: 0,
    warnings: 1,
  },
];
const summaryLevels = [
  {
    name: "collection",
    setup: (addresses) => ({ Savings: { addresses } }),
    row: (page) => page.getByRole("row").filter({ has: page.getByTestId("Savings-name") }),
  },
  {
    name: "extended key",
    setup: (addresses) => ({ Savings: { addresses: [], extendedKeys: [{ name: "Key", key: "xpub-test", addresses }] } }),
    row: (page) => page.getByTestId("xpub-test-row"),
  },
  {
    name: "descriptor",
    setup: (addresses) => ({ Savings: { addresses: [], descriptors: [{ name: "Desc", descriptor: "desc-test", addresses }] } }),
    row: (page) => page.getByTestId("desc-test-row"),
  },
];
for (const level of summaryLevels) {
  for (const scenario of summaryScenarios) {
    test(`${level.name} row with ${scenario.name} shows the matching balance icon`, async ({ page }) => {
      await openApp(page, { collections: level.setup(scenario.addresses) });
      await expect(page.getByTestId("Savings-name")).toBeVisible();
      const row = level.row(page);
      await expect(row).toBeVisible();
      if (scenario.text) await expect(row.getByText(scenario.text, { exact: true }).first()).toBeVisible();
      await expect(row.getByRole("img", { name: "Balances match expected" })).toHaveCount(scenario.checks);
      await expect(row.getByRole("img", { name: "Unaccepted balance changes" })).toHaveCount(scenario.warnings);
    });
  }
}

test("unknown paths show a page not found panel that returns to the Watch List", async ({
  page,
}) => {
  await openApp(page, { collections: populated });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("button", { name: "Go to Watch List" }).click();
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("known pages still resolve with different letter case", async ({ page }) => {
  await openApp(page, { collections: populated });
  await page.goto("/Integrations");
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  await expect(page.getByTestId("integrations-button")).toHaveAttribute("aria-current", "page");
});

test("the active header nav icon is highlighted", async ({ page }) => {
  await openApp(page, { collections: populated });
  await expect(page.getByTestId("watch-list-button")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("watch-list-button")).toHaveCSS(
    "background-color",
    "rgba(77, 244, 255, 0.14)"
  );
  await expect(page.getByTestId("integrations-button")).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)"
  );
});

test("the page declares one dark theme color", async ({ page }) => {
  await openApp(page, { collections: populated });
  const colors = await page
    .locator('meta[name="theme-color"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("content")));
  expect(colors).toEqual(["#2a1b50"]);
});

test("delete buttons are red and a configured notification bell is green", async ({ page }) => {
  const danger = "rgb(255, 87, 87)";
  const success = "rgb(123, 255, 160)";
  await openApp(page, {
    collections: {
      Savings: {
        ...populated.Savings,
        notify: { chatId: "12345" },
        extendedKeys: [
          { name: "Key", key: "xpubKey", derivationPath: "m/0", addresses: [] },
        ],
      },
      ...empty,
    },
  });

  // One delete button from each row type: collection, extended key and address
  for (const row of ["Savings", "xpubKey", "savings0"]) {
    await expect(page.getByTestId(`${row}-delete-button`)).toHaveCSS("color", danger);
  }

  await expect(page.getByTestId("Savings-notify-button")).toHaveCSS("color", success);
  await expect(page.getByTestId("Empty-notify-button")).toHaveCSS("color", "rgb(255, 255, 255)");
});

test("a collapsed extended key or descriptor stays collapsed when its address count changes", async ({
  page,
}) => {
  const derived = (prefix, count) =>
    Array.from({ length: count }, (_, index) => ({
      address: `${prefix}${index}`,
      name: `${prefix} ${index}`,
      actual: amounts,
      expect: amounts,
    }));
  const withDerived = (count) => ({
    Savings: {
      addresses: [],
      extendedKeys: [
        { name: "Key", key: "xpubKey", derivationPath: "m/0", addresses: derived("keyAddr", count) },
      ],
      descriptors: [
        { name: "Desc", descriptor: "pkh(xpubDesc/0/*)", addresses: derived("descAddr", count) },
      ],
    },
  });
  await openApp(page, { collections: withDerived(1) });
  await expect(page.getByTestId("xpubKey-expanded")).toBeVisible();
  await expect(page.getByTestId("pkh(xpubDesc/0/*)-expanded")).toBeVisible();

  for (const id of ["xpubKey", "pkh(xpubDesc/0/*)"]) {
    await page.getByTestId(`${id}-expand-button`).click();
    await expect(page.getByTestId(`${id}-expand-button`)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId(`${id}-expanded`)).toBeHidden();
  }

  // Background polling derives a second address for each set
  socket.send(JSON.stringify({ event: "updateState", data: { collections: withDerived(2) } }));
  // The header's address count shows the new total, and its rows are not rendered while collapsed
  await expect(page.getByTestId("xpubKey-row").getByText("2", { exact: true })).toBeVisible();
  await expect(page.getByTestId("pkh(xpubDesc/0/*)-row").getByText("2", { exact: true })).toBeVisible();

  for (const id of ["xpubKey", "pkh(xpubDesc/0/*)"]) {
    await expect(page.getByTestId(`${id}-expand-button`)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId(`${id}-expanded`)).toBeHidden();
  }
});

// Timers only move on runFor, so notification timeouts and transitions are exact.
// Pause just ahead of the page's clock: a long jump would drop the socket as stale.
const pauseClock = async (page) => {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
};

test("an error notification stays on outside clicks and closes on Close or Escape", async ({
  page,
}) => {
  await page.clock.install();
  await openApp(page, {
    path: "/config",
    onRequest: (event, reply) => {
      if (event === "getConfig") reply({});
      if (event === "saveConfig") reply({ error: "Invalid API URL" });
    },
  });
  const save = page.getByRole("button", { name: "Save Configuration" });
  await expect(save).toBeEnabled();
  await pauseClock(page);
  const notification = page.getByTestId("config-notification");

  for (const dismiss of [
    () => notification.getByRole("button", { name: "Close" }).click(),
    () => page.keyboard.press("Escape"),
  ]) {
    await save.click();
    await expect(notification).toContainText("Invalid API URL");
    // MUI starts listening for outside clicks on a timer
    await page.clock.runFor(1000);
    await page.getByTestId("config-api").click();
    // Long enough for a closing transition to finish
    await page.clock.runFor(1000);
    await expect(notification).toBeVisible();

    await dismiss();
    await page.clock.runFor(1000);
    await expect(notification).toHaveCount(0);
  }
});

test("a replacement notification gets a full timeout before auto-hiding", async ({ page }) => {
  let replyToRefresh;
  await page.clock.install();
  await openApp(page, {
    collections: populated,
    onRequest: (event, reply) => {
      if (event === "refreshBalance") replyToRefresh = reply;
    },
  });
  const refresh = page.getByTestId("savings0-refresh-button");
  await expect(refresh).toBeVisible();
  await pauseClock(page);
  const notification = page.getByTestId("notification");

  await refresh.click();
  await expect(notification).toContainText("Refreshing balance for Savings 0");
  await expect.poll(() => Boolean(replyToRefresh)).toBe(true);
  await page.clock.runFor(5000);
  replyToRefresh({ error: "API unavailable" });
  await expect(notification).toContainText("Failed to refresh balance: API unavailable");

  await page.clock.runFor(5000);
  await expect(notification).toBeVisible();
  await page.clock.runFor(2000);
  await expect(notification).toHaveCount(0);
});
