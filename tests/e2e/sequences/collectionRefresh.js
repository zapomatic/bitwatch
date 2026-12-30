import { expect } from "@playwright/test";
import testData from "../../../test-data/keys.json" with { type: "json" };
import findAndClick from "../lib/findAndClick.js";
import { mockApi } from "../lib/ports.js";

export default async (page) => {
  const address = testData.plain.zapomatic;
  const balance = page.getByTestId(`${address}-chain-in`);
  await expect(balance).toHaveText("0.00010000 ₿");

  const mockEndpoint = `${mockApi}/api/address/${address}`;
  const initialResponse = await page.request.get(mockEndpoint);
  expect(initialResponse.ok()).toBe(true);
  const initialBalance = await initialResponse.json();

  const seedBalance = async (response) => {
    const result = await page.request.get(mockEndpoint, {
      headers: { "x-test-response": JSON.stringify(response) },
    });
    expect(result.ok()).toBe(true);
  };

  await seedBalance({
    ...initialBalance,
    chain_stats: { ...initialBalance.chain_stats, funded_txo_sum: 20000 },
  });
  try {
    await findAndClick(page, "refresh-all-balances");
    await expect(page.getByTestId("notification")).toContainText(
      "Balance refresh queued"
    );
    await expect(balance).toHaveText("0.00020000 ₿");
  } finally {
    await seedBalance(initialBalance);
  }
};
