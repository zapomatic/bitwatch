import { expect, test } from "@playwright/test";

const empty = {
  Empty: { addresses: [], extendedKeys: [], descriptors: [] },
};

const viewports = [
  { width: 1280, height: 720 },
  { width: 375, height: 812 },
];

// Each dialog is opened from the empty-collection buttons. "filled" holds
// values that pass client-side checks, so the server reply is what shows.
const dialogs = [
  {
    name: "Address",
    open: "Empty-empty-add-address",
    dialog: "address-dialog",
    submit: "address-dialog-save",
    filled: {
      "address-name-input": "Named",
      "address-input": "bc1qexample",
    },
  },
  {
    name: "Extended key",
    open: "Empty-empty-add-extended-key",
    dialog: "extended-key-dialog",
    submit: "extended-key-submit-button",
    filled: {
      "extended-key-name-input": "Key",
      "extended-key-key-input": "xpubexample",
      "extended-key-path-input": "m/84'/0'/0'",
    },
  },
  {
    name: "Descriptor",
    open: "Empty-empty-add-descriptor",
    dialog: "descriptor-dialog",
    submit: "descriptor-submit-button",
    filled: {
      "descriptor-name-input": "Desc",
      "descriptor-input": "wpkh(xpubexample/0/*)",
    },
  },
];

const serverMessage = "Address already exists in this collection";

// Replies to add events with serverError when it is set
const openApp = async (page, { serverError } = {}) => {
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") {
        const data = { websocketState: "CONNECTED", apiState: "GOOD" };
        ws.send(JSON.stringify({ ack: id, data }));
      }
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections: empty } }));
      }
      if (serverError && event.startsWith("add") && id !== undefined) {
        ws.send(JSON.stringify({ ack: id, data: { error: serverError } }));
      }
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("Empty-name")).toBeVisible();
  await page.getByRole("button", { name: "Expand Empty collection" }).click();
  // The buttons inside move while the row expands, so an early click misses them
  await expect(page.locator(".MuiCollapse-entered")).toBeVisible();
};

const openDialog = async (page, dialog) => {
  await page.getByTestId(dialog.open).click();
  const root = page.getByTestId(dialog.dialog);
  await expect(root).toBeVisible();
  return root;
};

// Scrolls the dialog body to its last line, as a user would before pressing Save
const scrollToBottom = async (root) => {
  const content = root.locator(".MuiDialogContent-root");
  await content.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(() => content.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThanOrEqual(1);
};

const expectAlertVisibleAboveSubmit = async (page, root, submitId) => {
  const alert = root.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toBeInViewport({ ratio: 1 });
  const submit = page.getByTestId(submitId);
  const [alertBox, submitBox] = await Promise.all([alert.boundingBox(), submit.boundingBox()]);
  expect(alertBox.y + alertBox.height).toBeLessThanOrEqual(submitBox.y);
};

for (const viewport of viewports) {
  for (const dialog of dialogs) {
    const label = `${viewport.width}x${viewport.height}`;

    test(`${dialog.name} dialog shows a client-side error in view at ${label}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openApp(page);
      const root = await openDialog(page, dialog);
      await scrollToBottom(root);

      await page.getByTestId(dialog.submit).click();
      await expectAlertVisibleAboveSubmit(page, root, dialog.submit);
    });

    test(`${dialog.name} dialog shows a server error in view at ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openApp(page, { serverError: serverMessage });
      const root = await openDialog(page, dialog);
      for (const [testId, value] of Object.entries(dialog.filled)) {
        await root.getByTestId(testId).fill(value);
      }
      await scrollToBottom(root);

      await page.getByTestId(dialog.submit).click();
      await expect(root.getByRole("alert")).toHaveText(serverMessage);
      await expectAlertVisibleAboveSubmit(page, root, dialog.submit);
    });
  }
}
