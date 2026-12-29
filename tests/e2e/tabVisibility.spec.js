import { test, expect } from "@playwright/test";
import findAndClick from "./lib/findAndClick.js";
import loadApp from "./sequences/loadApp.js";

test.describe("Addresses page visibility", () => {
  test("an open dialog keeps its text when the page is hidden and shown again", async ({ page }) => {
    await loadApp(page);
    await findAndClick(page, "watch-list-button");

    const name = "Visibility Collection";
    await findAndClick(page, "new-collection-button");
    const collectionInput = page.locator('.crystal-input[aria-label="Collection Name"]');
    await collectionInput.fill(name);
    await collectionInput.press("Enter");
    await expect(page.getByTestId(`${name}-name`)).toBeVisible();

    await findAndClick(page, `${name}-add-extended-key`);
    await page.fill('[data-testid="extended-key-name-input"]', "Typed before switching");

    // Simulate returning to the tab
    await page.evaluate(() => document.dispatchEvent(new globalThis.Event("visibilitychange")));

    await expect(page.getByTestId("extended-key-dialog")).toBeVisible();
    await expect(page.getByTestId("extended-key-name-input")).toHaveValue("Typed before switching");
  });
});
