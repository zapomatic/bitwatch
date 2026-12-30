import { expect } from "@playwright/test";

export default async (page) => {
  // Navigate to the app and wait for it to load
  console.log("Navigating to app...");
  await page.goto("/");
  console.log("Waiting for network idle...");
  await page.waitForLoadState("networkidle");
  await page.waitForSelector("text=bitwatch");
  console.log("Page loaded");

  // Small delay to ensure page is fully loaded
  await page.waitForTimeout(1000);

  // Wait for status indicators to be present
  console.log("Waiting for status indicators...");
  await page.waitForSelector('[data-testid="bitwatch-socket-status"]');
  await page.waitForSelector('[data-testid="mempool-socket-status"]');

  // Verify the states
  await expect(
    page.getByLabel("Bitwatch Socket status: CONNECTED")
  ).toBeVisible();
  console.log("Server connected");

  await expect(
    page.getByLabel("Mempool Socket status: CONNECTED")
  ).toBeVisible();
  console.log("Mempool Socket connected");
};
