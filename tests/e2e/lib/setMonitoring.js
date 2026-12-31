import { expect } from "@playwright/test";

export default async (page, monitor) => {
  if (!monitor) return;
  for (const [setting, value] of Object.entries(monitor)) {
    const testId = `address-monitor-${setting.replace("_", "-")}`;
    const select = page.getByTestId(testId);
    const input = select.locator("input");
    // Choosing the current value again changes nothing
    if ((await input.inputValue()) !== value) {
      await select.getByRole("combobox").click();
      await page.getByTestId(`${testId}-${value}`).click();
      await expect(page.getByRole("listbox")).toBeHidden();
    }
    await expect(input).toHaveValue(value);
  }
};
