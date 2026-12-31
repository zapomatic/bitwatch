import { expect, test } from "@playwright/test";

// Holds each saveConfig request until the test replies to it
let saves;

test.beforeEach(async ({ page }) => {
  saves = [];
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, data, id } = JSON.parse(message);
      const reply = (response) =>
        socket.send(JSON.stringify({ ack: id, data: response }));
      if (event === "client") {
        reply({ websocketState: "CONNECTED", apiState: "GOOD" });
      } else if (event === "getConfig") {
        reply({});
      } else if (event === "requestState") {
        socket.send(
          JSON.stringify({ event: "updateState", data: { collections: {} } })
        );
      } else if (event === "saveConfig") {
        saves.push({ data, reply });
      }
    });
  });
});

const openConfig = async (page) => {
  await page.goto("/config");
  // Save stays disabled until the saved configuration has loaded
  await expect(page.getByTestId("save-configuration")).toBeEnabled();
};

// Clicks save and returns the request the server received for it
const save = async (page) => {
  const count = saves.length;
  await page.getByTestId("save-configuration").click();
  await expect.poll(() => saves.length).toBe(count + 1);
  return saves.at(-1);
};

test("the Mempool UI value is sent with the configuration", async ({ page }) => {
  await openConfig(page);
  const mempoolUI = "https://mempool.example.test";
  await page.getByTestId("config-mempoolUI").fill(mempoolUI);
  const request = await save(page);
  expect(request.data.mempoolUI).toBe(mempoolUI);
  request.reply({ success: true });
});

for (const testId of ["use-local-node", "use-public-api"]) {
  test(`${testId} resets the Mempool UI value`, async ({ page }) => {
    await openConfig(page);
    const mempoolUI = page.getByTestId("config-mempoolUI");
    await mempoolUI.fill("https://mempool.example.test");
    await page.getByTestId(testId).click();
    await expect(mempoolUI).toHaveValue("");
  });
}

test("a rejected save shows the error and keeps update-all checked", async ({ page }) => {
  await openConfig(page);
  const updateAll = page.getByTestId("config-update-all-addresses");
  await updateAll.check({ force: true });
  const request = await save(page);

  const message = "Mempool UI must start with http:// or https://";
  request.reply({ error: message });

  const notification = page.getByTestId("config-notification");
  await expect(notification).toContainText(message);
  await expect(notification).toHaveAttribute("data-severity", "error");
  await expect(updateAll).toBeChecked();
});

test("a successful save unchecks update-all", async ({ page }) => {
  await openConfig(page);
  const updateAll = page.getByTestId("config-update-all-addresses");
  await updateAll.check({ force: true });
  const request = await save(page);

  request.reply({ success: true });
  await expect(page.getByTestId("config-notification")).toContainText(
    "Configuration saved successfully and all addresses updated"
  );
  await expect(updateAll).not.toBeChecked();
});
