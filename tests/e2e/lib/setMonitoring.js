export default async (page, monitor) => {
  if (!monitor) return;
  for (const [setting, value] of Object.entries(monitor)) {
    const testId = `address-monitor-${setting.replace("_", "-")}`;
    await page.getByTestId(testId).click();
    await page.getByTestId(`${testId}-${value}`).click();
    // The closing menu covers the page, so the next click has to wait for it
    await page.getByRole("listbox").waitFor({ state: "hidden" });
  }
};
