import { expect } from "@playwright/test";
import findAndClick from "../lib/findAndClick.js";

export default async (page) => {
  // Navigate to integrations
  await findAndClick(page, "integrations-button");
  console.log("Integrations opened");
  await expect(page.getByRole("button", { name: "Save Integrations" })).toBeEnabled();

  // Fill in Telegram configuration
  await page.fill(
    "#telegram-token",
    "123456789:ABCdefGHIjklMNOpqrsTUVwxyz123456789"
  );
  await page.fill("#telegram-chatid", "test-chat-id");
  await page.selectOption("#telegram-link-target", "public");
  await page.getByTestId("telegram-link-preview").uncheck();
  console.log("Telegram config filled");

  // Save the configuration
  await findAndClick(page, "save-integrations");
  console.log("Integrations saved");

  // Wait for the success notification
  const notification = page.getByRole("alert");
  await expect(notification).toBeVisible();
  await expect(notification).toContainText("Integrations saved successfully");
  await expect(notification).toHaveAttribute("data-severity", "success");
  console.log("Success notification verified");

  // Link settings persist when the page is re-opened (re-fetched from server)
  await findAndClick(page, "settings-button");
  await findAndClick(page, "integrations-button");
  await expect(page.locator("#telegram-link-target")).toHaveValue("public");
  await expect(page.getByTestId("telegram-link-preview")).not.toBeChecked();
  console.log("Telegram link settings persisted");

  // The saved token is never sent back to the page
  const tokenInput = page.locator("#telegram-token");
  await expect(tokenInput).toHaveAttribute("type", "password");
  await expect(tokenInput).toHaveValue("");
  await expect(tokenInput).toHaveAttribute(
    "placeholder",
    "Saved. Enter a new token to replace it."
  );

  // Saving without typing a token keeps it: a missing one would warn instead
  await findAndClick(page, "save-integrations");
  await expect(notification).toContainText("Integrations saved successfully");
  console.log("Saved Telegram token kept and not shown");
};
