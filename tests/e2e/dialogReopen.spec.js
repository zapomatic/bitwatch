import { expect, test } from "@playwright/test";

const collections = {
  Savings: { addresses: [] },
  Stored: {
    addresses: [{ address: "bc1qstored", name: "Stored address" }],
    extendedKeys: [
      { name: "Stored key", key: "xpubStored", derivationPath: "m/0" },
    ],
    descriptors: [
      { name: "Stored descriptor", descriptor: "pkh(xpubStored/1/*)" },
    ],
  },
};

const dialogs = [
  {
    button: "Savings-add-address",
    dialog: "address-dialog",
    cancel: "address-dialog-cancel",
    fields: {
      "address-name-input": "previous",
      "address-input": "bc1qprevious",
      "address-notify-chatid-input": "123",
    },
  },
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

let server;

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket("**/ws", (socket) => {
    server = socket;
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

const editDialogs = [
  {
    edit: "bc1qstored-edit-button",
    add: "Savings-add-address",
    cancel: "address-dialog-cancel",
    save: "address-dialog-save",
    name: "address-name-input",
    value: "Stored address",
    title: "Edit Address",
  },
  {
    edit: "xpubStored-edit-button",
    add: "Stored-add-extended-key",
    cancel: "extended-key-cancel-button",
    save: "extended-key-submit-button",
    name: "extended-key-name-input",
    value: "Stored key",
    title: "Edit Extended Key",
  },
  {
    edit: "pkh(xpubStored/1/*)-edit-button",
    add: "Stored-add-descriptor",
    cancel: "descriptor-cancel-button",
    save: "descriptor-submit-button",
    name: "descriptor-name-input",
    value: "Stored descriptor",
    title: "Edit Descriptor",
  },
];

for (const { edit, add, cancel, save, name, value, title } of editDialogs) {
  test(`${title} keeps its title and fields while closing`, async ({
    page,
  }) => {
    await page.getByTestId(edit).click();
    await expect(page.getByTestId(name)).toHaveValue(value);
    // Read part way through the fade, in the page so it cannot finish first
    const closing = await page.evaluate(
      async ({ cancelId, saveId, nameId }) => {
        const find = (testId) =>
          globalThis.document.querySelector(`[data-testid="${testId}"]`);
        find(cancelId).click();
        await new Promise((resolve) => setTimeout(resolve, 50));
        return {
          title: globalThis.document.querySelector('[role="dialog"] h2')
            ?.textContent,
          save: find(saveId)?.textContent,
          name: find(nameId)?.value,
        };
      },
      { cancelId: cancel, saveId: save, nameId: name }
    );
    expect(closing).toEqual({ title, save: "Save", name: value });
    await expect(page.getByRole("dialog")).toBeHidden();

    // The kept entry does not leak into a new one, and Edit reads it again
    await page.getByTestId(add).click();
    await expect(page.getByTestId(name)).toHaveValue("");
    await page.getByTestId(cancel).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByTestId(edit).click();
    await expect(page.getByTestId(name)).toHaveValue(value);
  });
}

// Saving would add the collection back
for (const { button, dialog } of dialogs) {
  test(`${dialog} closes when its collection is removed`, async ({ page }) => {
    await page.getByTestId(button).click();
    await expect(page.getByTestId(dialog)).toBeVisible();
    const data = { collections: { Stored: collections.Stored } };
    server.send(JSON.stringify({ event: "updateState", data }));
    await expect(page.getByTestId(dialog)).toBeHidden();
  });
}
