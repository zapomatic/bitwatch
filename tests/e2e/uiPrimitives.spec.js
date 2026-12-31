import { expect, test } from "@playwright/test";

// How the controls in client/src/components/ui behave in a browser. What they
// render before use is covered by tests/unit/uiPrimitives.test.js

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const alerts = { chain_in: "alert", chain_out: "alert", mempool_in: "alert", mempool_out: "alert" };
const collections = {
  Savings: {
    addresses: [
      { address: "bc1qlive", name: "Live one", actual: amounts, expect: amounts, monitor: alerts, trackWebsocket: true },
    ],
    extendedKeys: [],
    descriptors: [],
  },
};

let sent;

// Requests that no test here answers are left waiting
test.beforeEach(async ({ page }) => {
  sent = [];
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      sent.push(event);
      const acks = {
        client: { websocketState: "CONNECTED", apiState: "GOOD" },
        getConfig: { monitor: alerts },
        refreshBalance: { error: "API unavailable" },
      };
      if (acks[event]) ws.send(JSON.stringify({ ack: id, data: acks[event] }));
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections } }));
      }
    });
  });
});

const openDialog = async (page, button = "Savings-add-address") => {
  await page.goto("/");
  await page.getByTestId(button).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
};

// A dialog that is closing still shows for a moment
const expectStaysOpen = async (page, dialog) => {
  await page.waitForTimeout(300);
  await expect(dialog).toBeVisible();
};

const center = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return [x + width / 2, y + height / 2];
};

test("a dialog is named, focuses its first field and gives the focus back", async ({ page }) => {
  // This form scrolls, which would otherwise take the focus
  const dialog = await openDialog(page, "Savings-add-extended-key");
  await expect(dialog).toHaveAccessibleName("Add Extended Key");
  await expect(page.getByTestId("extended-key-name-input")).toBeFocused();

  await page.keyboard.press("Escape");
  // Gone from the page, not only hidden
  await expect(page.getByTestId("extended-key-dialog")).toHaveCount(0);
  await expect(page.getByTestId("Savings-add-extended-key")).toBeFocused();
});

test("only a click that starts and ends on the backdrop closes a dialog", async ({ page }) => {
  const dialog = await openDialog(page);
  const name = page.getByTestId("address-name-input");
  await dialog.getByRole("heading", { name: "Add Address" }).click();
  await expect(name).toBeVisible();

  // Selecting text and letting go outside
  await name.fill("Cold storage");
  await page.mouse.move(...(await center(name)));
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expectStaysOpen(page, dialog);
  await expect(name).toHaveValue("Cold storage");

  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
});

test("a dialog takes no more input while it closes", async ({ page }) => {
  const dialog = await openDialog(page, "Savings-notify-button");
  await page.getByTestId("Savings-notify-save").dblclick();
  await expect(dialog).toHaveCount(0);
  const saves = () => sent.filter((event) => event === "editCollection");
  await expect.poll(() => saves().length).toBe(1);
  await page.waitForTimeout(200);
  expect(saves()).toHaveLength(1);
});

test("a select works from the keyboard", async ({ page }) => {
  const dialog = await openDialog(page);
  const select = dialog.getByRole("combobox", { name: "Chain In" });
  const list = page.getByRole("listbox", { name: "Chain In" });
  const alert = page.getByRole("option", { name: "Alert" });
  const accept = page.getByRole("option", { name: "Auto Accept" });
  const expectActive = async (option) =>
    expect(select).toHaveAttribute("aria-activedescendant", await option.getAttribute("id"));

  await select.focus();
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeVisible();
  await expect(select).toHaveAttribute("aria-expanded", "true");
  await expect(alert).toHaveAttribute("aria-selected", "true");
  await expectActive(alert);
  await page.keyboard.press("End");
  await expectActive(accept);
  // Around the end
  await page.keyboard.press("ArrowDown");
  await expectActive(alert);

  // Only the list closes, and nothing changes
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expectStaysOpen(page, dialog);
  await expect(select).toHaveText("Alert");

  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await expect(select).toHaveText("Auto Accept");
  await expect(select).toBeFocused();
  // Enter did not send the form either, which would show an error
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  // Tab leaves, and does not leave the list behind
  await page.keyboard.press(" ");
  await expect(list).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(list).toBeHidden();
  await expect(dialog.getByRole("combobox", { name: "Chain Out" })).toBeFocused();
});

test("a click outside an open list closes only the list", async ({ page }) => {
  const dialog = await openDialog(page);
  const select = dialog.getByRole("combobox", { name: "Chain In" });
  const list = page.getByRole("listbox");
  for (const outside of [
    () => dialog.getByRole("heading", { name: "Add Address" }).click(),
    () => page.mouse.click(5, 5),
  ]) {
    await select.click();
    await expect(list).toBeVisible();
    await outside();
    await expect(list).toBeHidden();
    await expectStaysOpen(page, dialog);
  }
});

test("an open list is never cut off", async ({ page }) => {
  // Wide, because the footer of a phone is tall enough to hold the list
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/config");
  const select = page.getByRole("combobox", { name: "Mempool Out" });
  for (const block of ["start", "end"]) {
    await select.evaluate((el, edge) => el.scrollIntoView({ block: edge }), block);
    await select.click();
    for (const option of await page.getByRole("option").all()) {
      await expect(option).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press("Escape");
  }
});

test("a combobox suggests, filters and takes any text", async ({ page }) => {
  const dialog = await openDialog(page, "Savings-add-extended-key");
  const path = dialog.getByRole("combobox", { name: "Derivation path" });
  const list = page.getByRole("listbox", { name: "Derivation Path" });
  const options = page.getByRole("option");

  await path.click();
  await expect(options).toHaveCount(10);
  await path.fill("M/84");
  await expect(options).toHaveCount(2);
  await expect(options.first()).toContainText("BIP84 native SegWit receive");

  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expectStaysOpen(page, dialog);
  await expect(path).toHaveValue("M/84");

  // Opened again, it offers everything
  await dialog.getByRole("button", { name: "Show Derivation Path options" }).click();
  await expect(options).toHaveCount(10);
  await options.filter({ hasText: "BIP86 Taproot change" }).click();
  await expect(path).toHaveValue("m/86'/0'/0'/1");
  await expect(list).toBeHidden();
  await expect(path).toBeFocused();

  await dialog.getByRole("button", { name: "Clear Derivation Path" }).click();
  await expect(path).toHaveValue("");
  await expect(path).toBeFocused();
  await path.fill("m/7");
  await expect(list).toBeHidden();
  await expect(path).toHaveValue("m/7");
});

test("a switch toggles with Space and from its label", async ({ page }) => {
  await openDialog(page);
  const track = page.getByRole("switch", { name: /^Track with WebSocket/ });
  await expect(track).not.toBeChecked();
  await track.focus();
  await page.keyboard.press("Space");
  await expect(track).toBeChecked();
  await page.getByText("Track with WebSocket").click();
  await expect(track).not.toBeChecked();
});

test("a tooltip stays while the pointer moves onto it", async ({ page }) => {
  await page.goto("/");
  const live = page.getByRole("img", { name: "WebSocket tracking enabled" });
  const tooltip = page.getByRole("tooltip");
  await expect(live).toHaveAccessibleDescription(/^Live tracking on/);

  await live.hover();
  await expect(tooltip).toContainText("Live tracking on");
  await expect(live).toHaveAccessibleDescription(/^Live tracking on/);
  // In steps, so that it also crosses the gap between them
  await page.mouse.move(...(await center(tooltip)), { steps: 20 });
  await page.waitForTimeout(300);
  await expect(tooltip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tooltip).toHaveCount(0);
});

test("a tooltip opens for keyboard focus and closes with Escape", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  const settings = page.getByRole("button", { name: "Settings" });
  const tooltip = page.getByRole("tooltip", { name: "Settings" });
  await page.getByRole("button", { name: "Integrations" }).focus();
  await page.keyboard.press("Tab");
  await expect(settings).toBeFocused();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
});

test("holding a finger on a control shows its tooltip", async ({ page }) => {
  await page.goto("/");
  const live = page.getByRole("img", { name: "WebSocket tracking enabled" });
  const tooltip = page.getByRole("tooltip");
  await expect(live).toBeVisible();
  const touch = (type) => live.dispatchEvent(type, { pointerType: "touch" });

  // A tap, not a hold
  await touch("pointerdown");
  await touch("pointerup");
  await page.waitForTimeout(900);
  await expect(tooltip).toHaveCount(0);

  await touch("pointerdown");
  await expect(tooltip).toBeVisible();
  // Stays for a moment once the finger that covered it is lifted
  await touch("pointerup");
  await page.waitForTimeout(500);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveCount(0);
});

test("a notification waits while it is hovered", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByTestId("bc1qlive-refresh-button").click();
  const notification = page.getByTestId("notification");
  await expect(notification).toContainText("API unavailable");

  await notification.hover();
  await page.clock.runFor(20000);
  await expect(notification).toBeVisible();
  await page.mouse.move(5, 5);
  await page.clock.runFor(5000);
  await expect(notification).toBeVisible();
  await page.clock.runFor(2000);
  await expect(notification).toHaveCount(0);
});

test("Escape closes a dialog before the notification behind it", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("bc1qlive-refresh-button").click();
  const notification = page.getByTestId("notification");
  await expect(notification).toContainText("API unavailable");
  await page.getByTestId("Savings-add-address").click();
  const dialog = page.getByRole("dialog");
  // Leaves no control in the dialog focused
  await dialog.getByRole("heading", { name: "Add Address" }).click();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(notification).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notification).toHaveCount(0);
});
