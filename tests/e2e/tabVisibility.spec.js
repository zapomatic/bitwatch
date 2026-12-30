import { expect, test } from "@playwright/test";
import findAndClick from "./lib/findAndClick.js";

const emptyCollection = { addresses: [], extendedKeys: [], descriptors: [] };

test.describe("Addresses page visibility", () => {
  test("an open dialog keeps its text when a state update arrives after the page is shown again", async ({
    page,
  }) => {
    let socket;
    const stateRequests = [];
    await page.routeWebSocket("**/ws", (ws) => {
      socket = ws;
      ws.onMessage((message) => {
        const { event, id } = JSON.parse(message);
        if (event === "client") {
          ws.send(JSON.stringify({ ack: id, data: { websocketState: "CONNECTED", apiState: "GOOD" } }));
        }
        if (event === "requestState") {
          stateRequests.push(event);
        }
      });
    });
    const sendState = (collections) =>
      socket.send(JSON.stringify({ event: "updateState", data: { collections } }));

    await page.goto("/");
    await expect.poll(() => stateRequests.length).toBeGreaterThan(0);
    sendState({ Savings: emptyCollection });
    await expect(page.getByTestId("Savings-name")).toBeVisible();

    await findAndClick(page, "watch-list-button");
    await findAndClick(page, "Savings-add-extended-key");
    await page.getByTestId("extended-key-name-input").fill("Typed before switching");
    await expect(page.getByTestId("extended-key-dialog")).toBeVisible();

    // Simulate returning to the tab; the app asks for state in response
    const requestsBefore = stateRequests.length;
    await page.evaluate(() => document.dispatchEvent(new globalThis.Event("visibilitychange")));
    await expect.poll(() => stateRequests.length).toBeGreaterThan(requestsBefore);

    // Answer that request with a state update that changes the list behind the dialog
    sendState({ Savings: emptyCollection, Updated: emptyCollection });
    await expect(page.getByTestId("Updated-name")).toBeVisible();

    await expect(page.getByTestId("extended-key-dialog")).toBeVisible();
    await expect(page.getByTestId("extended-key-name-input")).toHaveValue("Typed before switching");
  });
});
