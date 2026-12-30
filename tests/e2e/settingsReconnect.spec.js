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
}

test("footer resets Mempool Socket and API indicators on disconnect and restores on reconnect", async ({ page }) => {
  const sockets = [];
  const clientAcks = [];
  await page.routeWebSocket("**/ws", (socket) => {
    sockets.push(socket);
    socket.onMessage((message) => {
      const request = JSON.parse(message);
      if (request.event !== "client") return;
      clientAcks.push(() => socket.send(JSON.stringify({
        ack: request.id,
        data: {
          version: "1.8.0",
          websocketState: "CONNECTED",
          apiState: "GOOD",
          queueLength: 2,
        },
      })));
    });
  });

  await page.goto("/config");
  const server = page.getByTestId("bitwatch-socket-status");
  const mempool = page.getByTestId("mempool-socket-status");
  const api = page.getByTestId("api-status");

  await expect.poll(() => clientAcks.length).toBe(1);
  clientAcks[0]();
  await expect(server).toHaveText("Bitwatch Socket: CONNECTED");
  await expect(mempool).toHaveText("Mempool Socket: CONNECTED");
  await expect(api).toHaveText("API: GOOD (2)");

  await sockets[0].close();
  await expect(server).toHaveText("Bitwatch Socket: DISCONNECTED");
  await expect(mempool).toHaveText("Mempool Socket: DISCONNECTED");
  await expect(api).toHaveText("API: UNKNOWN");

  await expect.poll(() => clientAcks.length).toBe(2);
  clientAcks[1]();
  await expect(server).toHaveText("Bitwatch Socket: CONNECTED");
  await expect(mempool).toHaveText("Mempool Socket: CONNECTED");
  await expect(api).toHaveText("API: GOOD (2)");
});
