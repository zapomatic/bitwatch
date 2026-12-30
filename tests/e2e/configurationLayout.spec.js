import { expect, test } from "@playwright/test";

const box = (locator) => locator.boundingBox();

for (const [width, height] of [
  [1280, 800],
  [375, 812],
]) {
  test(`configuration page does not overlap itself at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/config");

    const group = page.getByRole("group", { name: "Default Monitor Settings" });
    await expect(
      page.getByText("Default Monitor Settings", { exact: true })
    ).toHaveCount(1);
    const heading = await box(
      page.getByRole("heading", { name: "Default Monitor Settings" })
    );
    const label = await box(group.locator("label", { hasText: "Chain In" }));
    expect(label.y).toBeGreaterThanOrEqual(heading.y + heading.height);

    const title = await box(
      page.getByRole("heading", { name: "Configuration", exact: true })
    );
    const panel = await box(page.locator(".crystal-panel"));
    for (const testId of ["use-local-node", "use-public-api"]) {
      const button = await box(page.getByTestId(testId));
      // Beside the title with a gap, or wrapped onto a line below it
      expect(
        button.x >= title.x + title.width + 12 ||
          button.y >= title.y + title.height + 12
      ).toBe(true);
      expect(button.x).toBeGreaterThanOrEqual(panel.x);
      expect(button.x + button.width).toBeLessThanOrEqual(
        panel.x + panel.width
      );
    }
  });
}
