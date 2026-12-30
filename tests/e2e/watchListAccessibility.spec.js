import { expect, test } from "@playwright/test";

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };

const collections = {
  Savings: {
    addresses: [
      {
        address: "savings0",
        name: "Savings 0",
        actual: amounts,
        expect: amounts,
        monitor: {
          chain_in: "auto-accept",
          chain_out: "alert",
          mempool_in: "auto-accept",
          mempool_out: "alert",
        },
      },
    ],
  },
};

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") {
        const data = { websocketState: "CONNECTED", apiState: "GOOD" };
        socket.send(JSON.stringify({ ack: id, data }));
      }
      if (event === "requestState") {
        socket.send(
          JSON.stringify({ event: "updateState", data: { collections } })
        );
      }
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
});

test("keyboard focus is visible on every sortable column header", async ({
  page,
}) => {
  const header = (column) => page.getByTestId(`sort-by-${column}`);
  const expectFocusRing = async (column) => {
    await expect(header(column)).toBeFocused();
    await expect(header(column)).toHaveCSS("outline-style", "solid");
    await expect(header(column)).toHaveCSS("outline-width", "2px");
  };

  await expect(header("name")).toHaveCSS("outline-style", "none");
  await header("name").focus();
  for (const column of ["addresses", "chain", "mempool"]) {
    await page.keyboard.press("Tab");
    await expectFocusRing(column);
  }
  // The column that is sorted already looks highlighted, so check it as well
  for (const column of ["chain", "addresses", "name"]) {
    await page.keyboard.press("Shift+Tab");
    await expectFocusRing(column);
  }
});

test("address rows expose how each balance is monitored", async ({ page }) => {
  for (const name of [
    "Auto-accept monitoring for chain in",
    "Alert monitoring for chain out",
    "Auto-accept monitoring for mempool in",
    "Alert monitoring for mempool out",
  ]) {
    await expect(page.getByRole("img", { name })).toBeVisible();
  }
});

test("footer statuses are exposed without being tab stops", async ({ page }) => {
  const footer = page.getByRole("contentinfo");

  for (const name of [
    "Bitwatch Socket status: CONNECTED",
    "Mempool Socket status: CONNECTED",
    "API Status: GOOD, Queue (0)",
  ]) {
    await expect(footer.getByRole("status", { name })).toBeVisible();
  }
  await expect(footer.locator("[tabindex]")).toHaveCount(0);
});
