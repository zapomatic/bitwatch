import { expect, test } from "@playwright/test";

const collections = { Savings: { addresses: [] } };

const dialogs = [
  {
    button: "Savings-add-extended-key",
    dialog: "extended-key-dialog",
    cancel: "extended-key-cancel-button",
    fields: {
      "extended-key-name-input": "previous",
      "extended-key-key-input": "xpubPrevious",
      "extended-key-gap-input": "7",
      "extended-key-initial-input": "8",
    },
  },
  {
    button: "Savings-add-descriptor",
    dialog: "descriptor-dialog",
    cancel: "descriptor-cancel-button",
    fields: {
      "descriptor-name-input": "previous",
      "descriptor-input": "pkh(xpubPrevious/0/*)",
      "descriptor-gap-input": "7",
      "descriptor-initial-input": "8",
    },
  },
];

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

for (const { button, dialog, cancel, fields } of dialogs) {
  test(`${dialog} never shows the previous entry when opened again`, async ({
    page,
  }) => {
    const ids = Object.keys(fields);
    // Clicks and reads in one step: the values are taken as soon as the fields
    // are in the page, before a later task can change them
    const openAndRead = (closeFirst) =>
      page.evaluate(
        async ({ buttonId, cancelId, testIds }) => {
          const find = (testId) =>
            globalThis.document.querySelector(`[data-testid="${testId}"]`);
          if (cancelId) {
            find(cancelId).click();
            await new Promise((resolve) => setTimeout(resolve, 30));
          }
          return new Promise((resolve) => {
            const read = () => {
              const inputs = testIds.map(find);
              if (inputs.every(Boolean)) {
                observer.disconnect();
                resolve(inputs.map((input) => input.value));
              }
            };
            const observer = new globalThis.MutationObserver(read);
            observer.observe(globalThis.document.body, {
              childList: true,
              subtree: true,
              attributes: true,
            });
            find(buttonId).click();
          });
        },
        {
          buttonId: button,
          cancelId: closeFirst ? cancel : null,
          testIds: Object.keys(fields),
        }
      );
    const fillFields = async () => {
      for (const [testId, value] of Object.entries(fields)) {
        await page.getByTestId(testId).fill(value);
      }
    };

    const defaults = await openAndRead(false);
    await fillFields();
    await page.getByTestId(cancel).click();
    await expect(page.getByTestId(dialog)).toBeHidden();
    expect(await openAndRead(false)).toEqual(defaults);

    // Opened again from the keyboard while it is still fading out
    await fillFields();
    expect(await openAndRead(true)).toEqual(defaults);
  });
}
