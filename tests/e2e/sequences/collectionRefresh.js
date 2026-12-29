import { expect } from "@playwright/test";
import findAndClick from "../lib/findAndClick.js";
import verifyBalance from "../lib/verifyBalance.js";
import testData from "../../../test-data/keys.json" with { type: "json" };

export default async (page) => {
  const addresses = await page.locator("tr.address-row").evaluateAll((rows) =>
    rows.map((row) => row.dataset.testid.replace(/-row$/, ""))
  );
  const testResponse = {
    chain_stats: { funded_txo_sum: 10000, spent_txo_sum: 0 },
    mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
  };

  for (const address of addresses) {
    await page.evaluate(
      ({ address, response }) => {
        window.__TEST_RESPONSES__ ??= {};
        window.__TEST_RESPONSES__[address] = JSON.stringify(response);
      },
      { address, response: testResponse }
    );
  }

  await findAndClick(page, "refresh-all-balances");
  await expect(page.getByTestId("notification")).toContainText(
    "Balance refresh queued"
  );
  for (const address of addresses) {
    await page.waitForFunction(
      (key) => !window.__TEST_RESPONSES__?.[key],
      address
    );
    await verifyBalance(page, address, { chain_in: "0.00010000 ₿" });
  }
};
