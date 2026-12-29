import { expect } from "@playwright/test";
import { request } from "node:http";
import findAndClick from "../lib/findAndClick.js";
import verifyBalance from "../lib/verifyBalance.js";

export default async (page) => {
  const addresses = await page.locator("tr.address-row").evaluateAll((rows) =>
    rows.map((row) => row.dataset.testid.replace(/-row$/, ""))
  );
  const originalResponse = {
    chain_stats: {
      funded_txo_count: 0,
      funded_txo_sum: 0,
      spent_txo_count: 0,
      spent_txo_sum: 0,
    },
    mempool_stats: {
      funded_txo_count: 0,
      funded_txo_sum: 0,
      spent_txo_count: 0,
      spent_txo_sum: 0,
    },
  };
  const refreshedResponse = {
    chain_stats: { funded_txo_sum: 10000, spent_txo_sum: 0 },
    mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
  };

  const seedResponse = async (address, response) => {
    await new Promise((resolve, reject) => {
      const req = request(
        `http://localhost:3006/api/address/${address}`,
        { headers: { "x-test-response": JSON.stringify(response) } },
        (res) => {
          res.resume();
          res.on("end", () => {
            if (res.statusCode >= 200 && res.statusCode < 300) resolve();
            else reject(new Error(`Failed to seed mock balance for ${address}`));
          });
        }
      );
      req.on("error", reject);
      req.end();
    });
  };

  for (const address of addresses) await seedResponse(address, refreshedResponse);

  try {
    await findAndClick(page, "refresh-all-balances");
    await expect(page.getByTestId("notification")).toContainText(
      "Balance refresh queued"
    );
    for (const address of addresses) {
      await verifyBalance(page, address, { chain_in: "0.00010000 ₿" });
    }
  } finally {
    for (const address of addresses) await seedResponse(address, originalResponse);
  }
};
