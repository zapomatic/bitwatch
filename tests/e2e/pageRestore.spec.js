import { expect, test } from "@playwright/test";

test("leaving disconnects, and only a page restored by Back reconnects", async ({ page }) => {
  let connections = 0;
  await page.routeWebSocket("**/ws", (socket) => {
    connections++;
    socket.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") {
        const data = { websocketState: "CONNECTED", apiState: "GOOD" };
        socket.send(JSON.stringify({ ack: id, data }));
      }
    });
  });
  // Playwright turns the back/forward cache off, so send its events by hand
  const send = (type, persisted) =>
    page.evaluate(
      ([name, init]) =>
        globalThis.dispatchEvent(new globalThis.PageTransitionEvent(name, init)),
      [type, { persisted }]
    );
  const status = (state) =>
    page.getByRole("status", { name: `Bitwatch Socket status: ${state}` });

  await page.goto("/");
  await expect(status("CONNECTED")).toBeVisible();

  // A cancelled navigation fires beforeunload and nothing else
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("beforeunload")));
  await expect(status("CONNECTED")).toBeVisible();
  expect(await page.evaluate(() => globalThis.socketIO.connected)).toBe(true);

  await send("pagehide", true);
  await expect(status("DISCONNECTED")).toBeVisible();
  await send("pageshow", false);
  expect(connections).toBe(1);
  await send("pageshow", true);
  await expect(status("CONNECTED")).toBeVisible();
  expect(connections).toBe(2);
});
