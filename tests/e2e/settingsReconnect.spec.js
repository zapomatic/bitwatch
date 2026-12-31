import { expect, test } from "@playwright/test";

const pages = [
  {
    path: "/config",
    event: "getConfig",
    saveButton: "Save Configuration",
    field: '[data-testid="config-api"]',
    savedValue: "http://mempool.example.test",
    config: { api: "http://mempool.example.test" },
  },
  {
    path: "/integrations",
    event: "getIntegrations",
    saveButton: "Save Integrations",
    field: "#telegram-chatid",
    savedValue: "123456",
    config: { telegram: { chatId: "123456" } },
  },
];

for (const { path, event, saveButton, field, savedValue, config } of pages) {
  test(`${path} retries an interrupted load and preserves edits after loading`, async ({ page }) => {
    const sockets = [];
    const requests = [];
    let reconnected = false;
    await page.routeWebSocket("**/ws", (socket) => {
      sockets.push(socket);
      socket.onMessage((message) => {
        const request = JSON.parse(message);
        if (request.event === "settingsTestReconnected") reconnected = true;
        if (request.event !== event) return;
        requests.push(() => socket.send(JSON.stringify({
          ack: request.id,
          data: config,
        })));
      });
    });

    await page.goto(path);
    const save = page.getByRole("button", { name: saveButton });
    const input = page.locator(field);
    await expect.poll(() => requests.length).toBe(1);
    await expect(save).toBeDisabled();

    await sockets[0].close();
    await expect(page.getByRole("alert")).toContainText("Connection lost");
    await expect.poll(() => requests.length).toBe(2);
    await expect(save).toBeDisabled();

    requests[1]();
    await expect(input).toHaveValue(savedValue);
    await expect(save).toBeEnabled();

    await input.fill("unsaved-edit");
    await page.evaluate(() => {
      const onConnect = () => {
        window.socketIO.off("connect", onConnect);
        window.socketIO.emit("settingsTestReconnected", {});
      };
      window.socketIO.on("connect", onConnect);
    });
    await sockets[1].close();
    await expect.poll(() => reconnected).toBe(true);
    await expect(input).toHaveValue("unsaved-edit");
    await expect(save).toBeEnabled();
    expect(requests).toHaveLength(2);
  });

  test(`${path} reports a failed first connection and loads once connected`, async ({ page }) => {
    let attempts = 0;
    const requests = [];
    await page.routeWebSocket("**/ws", (socket) => {
      attempts += 1;
      // Closing before the handler returns means the page never sees it open
      if (attempts === 1) return socket.close();
      socket.onMessage((message) => {
        const request = JSON.parse(message);
        if (request.event !== event) return;
        requests.push(() => socket.send(JSON.stringify({
          ack: request.id,
          data: config,
        })));
      });
    });

    await page.goto(path);
    const save = page.getByRole("button", { name: saveButton });
    await expect(page.getByRole("alert")).toContainText("Connection lost");
    await expect.poll(() => requests.length).toBe(1);
    await expect(save).toBeDisabled();

    requests[0]();
    await expect(page.locator(field)).toHaveValue(savedValue);
    await expect(save).toBeEnabled();
    expect(requests).toHaveLength(1);
  });
}

test("footer clears Mempool and API status when the Bitwatch socket drops and restores them on reconnect", async ({ page }) => {
  let blocked = false;
  const sockets = [];
  await page.routeWebSocket("**/ws", (socket) => {
    // Refuse reconnects while blocked so the footer stays disconnected
    if (blocked) {
      socket.close();
      return;
    }
    sockets.push(socket);
    socket.onMessage((message) => {
      const request = JSON.parse(message);
      if (request.event !== "client") return;
      socket.send(JSON.stringify({
        ack: request.id,
        data: { version: "test", websocketState: "CONNECTED", apiState: "GOOD", queueLength: 2 },
      }));
    });
  });

  await page.goto("/");
  const bitwatch = page.getByTestId("bitwatch-socket-status");
  const mempool = page.getByTestId("mempool-socket-status");
  const api = page.getByTestId("api-status");
  await expect(bitwatch).toHaveText("Bitwatch Socket: CONNECTED");
  await expect(mempool).toHaveText("Mempool Socket: CONNECTED");
  await expect(api).toHaveText("API: GOOD (2)");
  await page.evaluate(() => {
    window.footerReloadMarker = true;
  });

  blocked = true;
  await sockets[0].close();
  await expect(bitwatch).toHaveText("Bitwatch Socket: DISCONNECTED");
  await expect(mempool).toHaveText("Mempool Socket: DISCONNECTED");
  await expect(api).toHaveText("API: UNKNOWN");

  blocked = false;
  await expect(bitwatch).toHaveText("Bitwatch Socket: CONNECTED", { timeout: 15_000 });
  await expect(mempool).toHaveText("Mempool Socket: CONNECTED");
  await expect(api).toHaveText("API: GOOD (2)");
  expect(await page.evaluate(() => window.footerReloadMarker)).toBe(true);
});
