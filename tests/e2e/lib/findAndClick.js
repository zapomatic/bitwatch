import { expect } from "@playwright/test";

export default async (page, testId, options = {}) => {
  const { timeout = 10000, allowOverlay = false } = options;

  // Get the element using data-testid
  const element = page.getByTestId(testId);

  // Wait for the element to be visible
  await element.waitFor({ state: "visible", timeout });

  await element.scrollIntoViewIfNeeded();

  // Only check for overlays if we're not trying to click something in a dialog
  if (!allowOverlay) {
    // Wait for any overlays/dialogs to be gone
    await expect(
      page.locator(".MuiDialog-root:visible, .MuiModal-root:visible")
    ).toHaveCount(0, { timeout });
  }

  // click() itself waits until the element is stable and nothing covers it
  console.log(`Clicking element with testId: ${testId}`);
  await element.click({ timeout });
};
