import { expect, test } from "@playwright/test";

const addresses = (prefix, count, balance = {}) =>
  Array.from({ length: count }, (_, index) => {
    const amounts = {
      chain_in: 0,
      chain_out: 0,
      mempool_in: 0,
      mempool_out: 0,
      ...(index === 0 ? balance : {}),
    };
    return {
      address: `${prefix}${index}`,
      name: `${prefix} ${index}`,
      actual: amounts,
      expect: amounts,
    };
  });

// "Spent" received the most but holds the least, and "Extended" has no single
// addresses, so sorting by either of those numbers gives a different order.
const collections = {
  Spent: {
    addresses: addresses("spent", 2, {
      chain_in: 900,
      chain_out: 800,
      mempool_in: 90,
      mempool_out: 100,
    }),
  },
  Extended: {
    addresses: [],
    extendedKeys: [
      {
        name: "Key",
        key: "xpub-test",
        addresses: addresses("extended", 3, { chain_in: 300, mempool_in: 30 }),
      },
    ],
  },
  Single: {
    addresses: addresses("single", 1, { chain_in: 200, mempool_in: 20 }),
  },
};

const orders = {
  addresses: ["Single", "Spent", "Extended"],
  chain: ["Spent", "Single", "Extended"],
  mempool: ["Spent", "Single", "Extended"],
};

test("each column sorts by the number it shows", async ({ page }) => {
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      if (JSON.parse(message).event !== "requestState") return;
      socket.send(
        JSON.stringify({ event: "updateState", data: { collections } })
      );
    });
  });
  await page.goto("/");

  const names = page.locator('tr.collection-row [data-testid$="-name"]');
  for (const [column, ascending] of Object.entries(orders)) {
    await page.getByTestId(`sort-by-${column}`).click();
    await expect(names).toHaveText(ascending);
    await page.getByTestId(`sort-by-${column}`).click();
    await expect(names).toHaveText(ascending.toReversed());
  }
});
