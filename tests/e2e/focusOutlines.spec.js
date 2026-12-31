import { expect, test } from "@playwright/test";

const cyan = "rgb(77, 244, 255)";

const collections = {
  Savings: { addresses: [], extendedKeys: [], descriptors: [] },
};

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      const acks = {
        client: { version: "1.2.3", websocketState: "CONNECTED", apiState: "GOOD" },
        getConfig: {},
        getIntegrations: { telegram: { chatId: "12345", hasToken: true } },
      };
      if (acks[event]) ws.send(JSON.stringify({ ack: id, data: acks[event] }));
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections } }));
      }
    });
  });
});

// Real key presses, so the browser treats the focus as coming from a keyboard
const tabTo = async (page, target) => {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${target}`);
};

const expectRing = async (target) => {
  await expect(target).toHaveCSS("outline-style", "solid");
  await expect(target).toHaveCSS("outline-width", "2px");
  await expect(target).toHaveCSS("outline-color", cyan);
};

const tabToRing = async (page, target) => {
  await tabTo(page, target);
  await expectRing(target);
};

// A switch focuses a hidden input, and the ring is drawn on its parent
const tabToSwitch = async (page, testId) => {
  const input = page.getByTestId(testId);
  await tabTo(page, input);
  await expectRing(input.locator(".."));
};

test("header, footer and Configuration controls show a focus ring", async ({
  page,
}) => {
  await page.goto("/config");
  await expect(page.getByTestId("save-configuration")).toBeEnabled();

  await tabToRing(page, page.getByRole("link", { name: /^Bitwatch/ }));
  // Not the current page, then the current one
  await tabToRing(page, page.getByTestId("integrations-button"));
  await tabToRing(page, page.getByTestId("settings-button"));
  await tabToRing(page, page.getByTestId("use-local-node"));
  const input = page.getByTestId("config-api");
  await tabToRing(page, input);
  await expect(input).toHaveCSS("border-top-color", cyan);
  await tabToSwitch(page, "config-debugLogging");
  await tabToRing(page, page.getByTestId("save-configuration"));
  await tabToRing(page, page.getByRole("link", { name: "Zap-O-Matic" }));
});

test("Integrations links, fields and buttons show a focus ring", async ({ page }) => {
  await page.goto("/integrations");
  await expect(page.getByTestId("save-integrations")).toBeEnabled();

  const token = page.locator("#telegram-token");
  await tabToRing(page, token);
  await expect(token).toHaveCSS("border-top-color", cyan);
  await tabToRing(page, page.getByRole("button", { name: "Clear Bot Token" }));
  await tabToRing(page, page.getByRole("link", { name: "@BotFather" }));
  await tabToRing(page, page.locator("#telegram-link-target"));
  await tabToSwitch(page, "telegram-link-preview");
  await tabToRing(page, page.getByTestId("save-integrations"));
});

test("Watch List icon buttons and dialog controls show focus", async ({ page }) => {
  await page.goto("/");

  await tabToRing(page, page.getByTestId("Savings-notify-button"));
  await page.keyboard.press("Enter");

  // The field takes focus as the dialog opens
  const field = page.getByTestId("Savings-notify-chatid-input");
  await expect(field).toBeFocused();
  const border = page.getByRole("dialog").locator("fieldset");
  await expect(border).toHaveCSS("border-top-style", "solid");
  await expect(border).toHaveCSS("border-top-width", "2px");
  await expect(border).toHaveCSS("border-top-color", cyan);
  await tabToRing(page, page.getByTestId("Savings-notify-cancel"));
});

test("the focus ripple does not pulse with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/config");

  const button = page.getByTestId("use-local-node");
  await tabTo(page, button);
  const pulse = button.locator(".MuiTouchRipple-childPulsate");
  await expect(pulse).toHaveCount(1);
  await expect(pulse).toHaveCSS("animation-name", "none");
});
