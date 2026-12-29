import { expect } from "@playwright/test";

const controls = (page) => [
  page.getByRole("heading", { name: "Watch List", exact: true }),
  page.getByRole("button", { name: "Export" }),
  page.getByRole("button", { name: "Import" }),
  page.getByTestId("refresh-all-balances"),
  page.getByTestId("display-unit-toggle"),
  page.getByTestId("new-collection-button"),
];

export default async (page) => {
  console.log("Testing Watch List toolbar layout...");
  const originalSize = page.viewportSize();

  // The panel hides overflow, so anything past its edge cannot be scrolled to
  for (const width of [375, 480, 600]) {
    await page.setViewportSize({ width, height: 800 });
    for (const control of controls(page)) {
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true, timeout: 5000 });
    }
  }

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const centers = [];
    for (const control of controls(page)) {
      const box = await control.boundingBox();
      centers.push(box.y + box.height / 2);
    }
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
  }

  await page.setViewportSize(originalSize);
};
