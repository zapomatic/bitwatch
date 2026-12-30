import { expect } from "@playwright/test";

export default async (page, monitor) => {
  if (!monitor) return;
  for (const [setting, value] of Object.entries(monitor)) {
    const testId = `address-monitor-${setting.replace("_", "-")}`;
    const select = page.getByTestId(testId);
    const input = select.locator("input");
    // Choosing the current value again changes nothing, and each menu is slow
    if ((await input.inputValue()) !== value) {
      await select.click();
      await page.getByTestId(`${testId}-${value}`).click();
      // The closing menu covers the page, so the next click has to wait for it
      await page.getByRole("listbox").waitFor({ state: "hidden" });
    }
    await expect(input).toHaveValue(value);
  }
};
