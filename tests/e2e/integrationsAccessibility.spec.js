import { expect, test } from "@playwright/test";

const saved = { telegram: { hasToken: true, chatId: "123456" } };

// Returns a function that answers the save the page is waiting on
const openIntegrations = async (page, config = saved) => {
  let answerSave;
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      const ack = (data) => ws.send(JSON.stringify({ ack: id, data }));
      if (event === "getIntegrations") ack(config);
      if (event === "saveIntegrations") answerSave = () => ack({ success: true });
    });
  });
  await page.goto("/integrations");
  await expect(page.getByRole("button", { name: "Save Integrations" })).toBeEnabled();
  return () => answerSave();
};

test("each Clear button is named and hands focus to its field", async ({ page }) => {
  await openIntegrations(page);

  for (const [name, selector] of [
    ["Clear Bot Token", "#telegram-token"],
    ["Clear Chat ID", "#telegram-chatid"],
  ]) {
    const clear = page.getByRole("button", { name, exact: true });
    const input = page.locator(selector);
    for (const key of ["Enter", "Space"]) {
      await input.fill("typed");
      await clear.press(key);
      await expect(input).toHaveValue("");
      await expect(input).toBeFocused();
    }
  }
});

test("field help stays outside the labels and describes each field", async ({ page }) => {
  await openIntegrations(page);
  const token = page.locator("#telegram-token");
  const chatId = page.locator("#telegram-chatid");

  await expect(page.locator("label a")).toHaveCount(0);
  await expect(token).toHaveAccessibleName("Bot Token");
  await expect(chatId).toHaveAccessibleName("Chat ID");
  await expect(token).toHaveAccessibleDescription(/Create a new bot with @BotFather/);
  await expect(chatId).toHaveAccessibleDescription(/Send a message to @userinfobot/);
  await expect(page.getByRole("link", { name: "@BotFather" })).toBeVisible();
  await expect(page.getByRole("link", { name: "@userinfobot" })).toBeVisible();
});

test("a saved token stays noted while a replacement is typed", async ({ page }) => {
  await openIntegrations(page);
  const token = page.locator("#telegram-token");

  await expect(token).toHaveAccessibleDescription(/A token is saved/);
  await token.fill("replacement");
  await expect(token).toHaveAccessibleDescription(/A token is saved/);
  await expect(page.getByText("A token is saved")).toBeVisible();

  await page.getByRole("button", { name: "Clear Bot Token" }).click();
  await expect(page.getByText("A token is saved")).toHaveCount(0);
});

test("no saved token note without a saved token", async ({ page }) => {
  await openIntegrations(page, {});
  await page.locator("#telegram-token").fill("first-token");
  await expect(page.getByText("A token is saved")).toHaveCount(0);
});

test("native controls are dark and placeholders are readable", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openIntegrations(page);
  const select = page.locator("#telegram-link-target");

  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(select).toHaveCSS("color-scheme", "dark");
  for (const option of await select.locator("option").all()) {
    await expect(option).toHaveCSS("background-color", "rgb(42, 27, 80)");
    await expect(option).toHaveCSS("color", "rgb(255, 255, 255)");
  }

  for (const selector of ["#telegram-token", "#telegram-chatid"]) {
    const contrast = await page.locator(selector).evaluate((input) => {
      const parse = (color) => {
        const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
        return { rgb: [r, g, b], a };
      };
      const over = (top, bottom) =>
        top.rgb.map((value, i) => value * top.a + bottom[i] * (1 - top.a));
      const luminance = (rgb) => {
        const [r, g, b] = rgb.map((value) => {
          const s = value / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };

      // Composite the translucent backgrounds behind the field
      const layers = [];
      for (let el = input; el; el = el.parentElement) {
        layers.unshift(parse(window.getComputedStyle(el).backgroundColor));
      }
      const background = layers.reduce((under, layer) => over(layer, under), [255, 255, 255]);

      const style = window.getComputedStyle(input, "::placeholder");
      const text = parse(style.color);
      text.a *= Number(style.opacity);
      const [dark, light] = [luminance(background), luminance(over(text, background))].sort(
        (a, b) => a - b
      );
      return (light + 0.05) / (dark + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  }
});

test("the link warning describes the select only while it applies", async ({ page }) => {
  await openIntegrations(page);
  const select = page.getByRole("combobox", { name: "Address links in alerts" });

  await expect(select).toHaveAccessibleDescription(/won.t open from your phone/);
  for (const value of ["public", "none"]) {
    await select.selectOption(value);
    await expect(select).toHaveAccessibleDescription("");
    await expect(select).not.toHaveAttribute("aria-describedby");
  }
});

test("the preview switch and the busy save button say what is shown", async ({ page }) => {
  const answerSave = await openIntegrations(page);
  await expect(page.getByTestId("telegram-link-preview")).toHaveAccessibleName(
    "Show link previews (unfurl address links in Telegram)"
  );

  const save = page.getByTestId("save-integrations");
  await save.click();
  await expect(save).toHaveAccessibleName("Saving...");
  await expect(save).toHaveAttribute("aria-busy", "true");

  answerSave();
  await expect(save).toHaveAccessibleName("Save Integrations");
  await expect(save).toHaveAttribute("aria-busy", "false");
});
