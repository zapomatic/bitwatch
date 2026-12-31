import { expect, test } from "@playwright/test";

const savedHint = "Saved. Enter a new token to replace it.";
const emptyHint = "Enter your Telegram bot token";
const saved = "Integrations saved successfully!";

// Each save is held until the test replies to it
let saves;

const openIntegrations = async (page, { hasToken }) => {
  saves = [];
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, data, id } = JSON.parse(message);
      const reply = (response) =>
        socket.send(JSON.stringify({ ack: id, data: response }));
      if (event === "saveIntegrations") saves.push({ data, reply });
      else if (event === "getIntegrations") {
        reply({ telegram: { chatId: "123", hasToken } });
      } else if (event === "client") {
        reply({ websocketState: "CONNECTED", apiState: "GOOD" });
      }
    });
  });
  await page.goto("/integrations");
  // The form is empty until the settings load, and they replace what was typed
  await expect(page.locator("#telegram-chatid")).toHaveValue("123");
};

// Saves and returns the held request
const save = async (page) => {
  const count = saves.length;
  await page.getByTestId("save-integrations").click();
  await expect.poll(() => saves.length).toBe(count + 1);
  return saves[count];
};

const clearButton = (page, inputId) =>
  page.locator(`#${inputId}`).locator("..").getByRole("button", { name: /^Clear/ });

test("erasing typed text keeps the saved token and Clear removes it", async ({
  page,
}) => {
  await openIntegrations(page, { hasToken: true });
  const token = page.locator("#telegram-token");
  const alert = page.getByTestId("notification");

  await token.fill("typed");
  await token.fill("");
  await expect(token).toHaveAttribute("placeholder", savedHint);
  const kept = await save(page);
  // An undefined token is left out of the message
  expect(kept.data.telegram).not.toHaveProperty("token");
  kept.reply({ success: true, hasToken: true });
  await expect(alert).toContainText(saved);

  await clearButton(page, "telegram-token").click();
  const cleared = await save(page);
  expect(cleared.data.telegram.token).toBe("");
  const warning =
    "Saved. Telegram stays off until you enter both a bot token and a chat ID.";
  cleared.reply({ success: true, warning, hasToken: false });
  await expect(alert).toContainText(warning);
  await expect(alert).toHaveAttribute("data-severity", "warning");
  await expect(token).toHaveAttribute("placeholder", emptyHint);
  await expect(clearButton(page, "telegram-token")).toBeDisabled();

  await clearButton(page, "telegram-chatid").click();
  await expect(page.locator("#telegram-chatid")).toHaveValue("");
  await expect(clearButton(page, "telegram-chatid")).toBeDisabled();
  const emptied = await save(page);
  expect(emptied.data.telegram.chatId).toBe("");
});

test("a failed save keeps the typed token and learns that it was stored", async ({
  page,
}) => {
  await openIntegrations(page, { hasToken: false });
  const token = page.locator("#telegram-token");
  const alert = page.getByTestId("notification");
  await expect(token).toHaveAttribute("placeholder", emptyHint);

  await token.fill("typed");
  const request = await save(page);
  expect(request.data.telegram.token).toBe("typed");
  request.reply({ error: "refused", hasToken: true });
  await expect(alert).toContainText("refused");
  await expect(alert).toHaveAttribute("data-severity", "error");
  await expect(token).toHaveValue("typed");

  await token.fill("");
  await expect(token).toHaveAttribute("placeholder", savedHint);
});

test("a token typed while a save is in flight is kept", async ({ page }) => {
  await openIntegrations(page, { hasToken: false });
  const token = page.locator("#telegram-token");

  await token.fill("first");
  const first = await save(page);
  await token.fill("second");
  first.reply({ success: true, hasToken: true });
  await expect(page.getByTestId("notification")).toContainText(saved);
  await expect(token).toHaveValue("second");

  const second = await save(page);
  expect(second.data.telegram.token).toBe("second");
});
