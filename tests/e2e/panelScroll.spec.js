import { expect, test } from "@playwright/test";

// The panel has no scrollbar, so anything that scrolls it hides its content for
// good. A scroll in the middle of a click also makes the click miss its button.
for (const path of ["/", "/config", "/integrations"]) {
  test(`the panel on ${path} cannot be scrolled out of place`, async ({
    page,
  }) => {
    await page.goto(path);
    const panel = page.locator(".crystal-panel").first();
    await expect(panel).toBeVisible();
    const position = await panel.evaluate((element) => {
      element.scrollTo(100, 100);
      return [element.scrollLeft, element.scrollTop];
    });
    expect(position).toEqual([0, 0]);
  });
}
