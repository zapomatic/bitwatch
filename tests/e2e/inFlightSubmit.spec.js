import { expect, test } from "@playwright/test";

const collections = {
  Savings: { addresses: [] },
  Stored: {
    addresses: [{ address: "bc1qstored", name: "Stored address", expect: {} }],
  },
};
const mutations = ["addCollection", "delete", "importCollections", "saveConfig", "addExtendedKey", "addDescriptor", "addAddress", "editAddress", "saveIntegrations"];

// Holds every mutation's reply until the test sends it
let sent;
let server;
// While down, connection attempts fail
let down;
// The status footer sends "client" on every connect
let connects;

test.beforeEach(async ({ page }) => {
  sent = [];
  down = false;
  connects = 0;
  await page.routeWebSocket("**/ws", (socket) => {
    if (down) return socket.close();
    server = socket;
    socket.onMessage((message) => {
      const { event, data, id } = JSON.parse(message);
      const reply = (response) =>
        socket.send(JSON.stringify({ ack: id, data: response }));
      if (mutations.includes(event)) sent.push({ event, data, reply });
      else if (event === "client") {
        connects += 1;
        reply({ websocketState: "CONNECTED", apiState: "GOOD" });
      } else if (event === "getConfig") reply({});
      else if (event === "requestState") {
        socket.send(
          JSON.stringify({ event: "updateState", data: { collections } })
        );
      } else if (event === "getIntegrations") {
        reply({ telegram: { chatId: "123", hasToken: true } });
      } else if (id !== undefined && data !== undefined) reply({});
    });
  });
});

// Triggers twice, then checks that one request went out and that the button
// comes back after an error reply
const expectSingleSend = async (button, trigger) => {
  const count = sent.length;
  await trigger();
  await expect(button).toBeDisabled();
  await button.dispatchEvent("click");
  await expect.poll(() => sent.length).toBe(count + 1);
  sent[count].reply({ error: "Nope" });
};

test("adding a collection sends one request", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("new-collection-button").click();
  const input = page.getByRole("textbox", { name: "Collection Name" });
  await input.fill("Spending");
  const add = page.getByRole("button", { name: "Add Collection", exact: true });
  await expectSingleSend(add, async () => {
    await input.press("Enter");
    await input.press("Enter");
  });
  await expect(add).toBeEnabled();
});

test("confirming a delete sends one request", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("Savings-delete-button").click();
  const confirm = page.getByTestId("delete-confirmation-confirm");
  await expectSingleSend(confirm, () => confirm.click());
  await expect(page.getByTestId("delete-confirmation-dialog")).toBeHidden();
  expect(sent).toHaveLength(1);
});

const chooseImport = async (page, data) => {
  await page.locator("#import-file").setInputFiles({
    name: "collections.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ collections: data })),
  });
};

test("confirming an import sends one request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  await chooseImport(page, collections);
  const confirm = page.getByRole("button", { name: "Import", exact: true }).last();
  await expectSingleSend(confirm, () => confirm.click());
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(sent).toHaveLength(1);
});

test("a successful delete closes its dialog", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("Savings-delete-button").click();
  const dialog = page.getByTestId("delete-confirmation-dialog");
  await page.getByTestId("delete-confirmation-confirm").click();
  await expect.poll(() => sent.length).toBe(1);
  sent[0].reply({ success: true });
  await expect(page.getByText("Successfully deleted")).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("a successful import closes its dialog", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  await chooseImport(page, collections);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  sent[0].reply({ success: true });
  await expect(page.getByText("Collections imported successfully")).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("a late delete reply leaves a newer confirmation open", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("Savings-delete-button").click();
  await page.getByTestId("delete-confirmation-confirm").click();
  await expect.poll(() => sent.length).toBe(1);
  await page.getByTestId("delete-confirmation-cancel").click();
  await expect(page.getByTestId("delete-confirmation-dialog")).toBeHidden();

  await page.getByTestId("Stored-delete-button").click();
  const dialog = page.getByTestId("delete-confirmation-dialog");
  const confirm = page.getByTestId("delete-confirmation-confirm");
  await expect(dialog).toContainText('Delete collection "Stored"');
  await expect(confirm).toBeDisabled();
  sent[0].reply({ success: true });
  await expect(page.getByText("Successfully deleted")).toBeVisible();
  // Longer than the dialog's fade, so a wrong close would have finished
  await page.waitForTimeout(500);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Delete collection "Stored"');
  await expect(confirm).toBeEnabled();
});

test("a late import reply leaves a newer import dialog open", async ({ page }) => {
  const other = { Other: { addresses: [] } };
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  await chooseImport(page, collections);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();

  await chooseImport(page, other);
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Import", exact: true });
  await expect(confirm).toBeDisabled();
  sent[0].reply({ success: true });
  await expect(page.getByText("Collections imported successfully")).toBeVisible();
  // Longer than the dialog's fade, so a wrong close would have finished
  await page.waitForTimeout(500);
  await expect(dialog).toBeVisible();
  await expect(confirm).toBeEnabled();

  await confirm.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].data.collections).toEqual(other);
});

test("saving integrations sends one request", async ({ page }) => {
  await page.goto("/integrations");
  const save = page.getByTestId("save-integrations");
  await expectSingleSend(save, () => save.click());
  await expect(save).toBeEnabled();

  // A dropped connection settles the pending request too
  await save.click();
  await expect(save).toBeDisabled();
  await server.close();
  await expect(save).toBeEnabled();
});

test("saving the configuration sends one request", async ({ page }) => {
  await page.goto("/config");
  const save = page.getByTestId("save-configuration");
  await expectSingleSend(save, () => save.click());
  await expect(save).toBeEnabled();

  // A dropped connection settles the pending request too
  await save.click();
  await expect(save).toBeDisabled();
  await server.close();
  await expect(save).toBeEnabled();
});

for (const [name, path, open, button] of [
  [
    "delete",
    "/",
    (page) => page.getByTestId("Savings-delete-button").click(),
    "delete-confirmation-confirm",
  ],
  ["configuration save", "/config", () => {}, "save-configuration"],
]) {
  test(`a ${name} confirmed while disconnected fails and is not sent later`, async ({ page }) => {
    await page.goto(path);
    await open(page);
    const confirm = page.getByTestId(button);
    await expect(confirm).toBeEnabled();
    await expect.poll(() => connects).toBe(1);

    down = true;
    await server.close();
    await expect(page.getByTestId("bitwatch-socket-status")).toHaveText("Bitwatch Socket: DISCONNECTED");
    await confirm.click();
    await expect(page.getByRole("alert")).toContainText("Connection lost");
    // The delete dialog closes on an error; the save button stays on the page
    if (path === "/config") await expect(confirm).toBeEnabled();
    else await expect(page.getByTestId("delete-confirmation-dialog")).toBeHidden();

    down = false;
    // A replayed request would arrive before the footer's "client"
    await expect.poll(() => connects).toBe(2);
    expect(sent).toHaveLength(0);
  });
}

for (const [kind, fields] of [
  ["extended-key", { "name-input": "Cold", "key-input": "xpubExample" }],
  ["descriptor", { "name-input": "Cold", input: "pkh(xpubExample/0/*)" }],
]) {
  test(`adding an ${kind} sends one request`, async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Expand Savings collection").click();
    await page.getByTestId(`Savings-add-${kind}`).click();
    for (const [field, value] of Object.entries(fields)) {
      const testId = field === "input" ? `${kind}-input` : `${kind}-${field}`;
      await page.getByTestId(testId).fill(value);
    }
    const submit = page.getByTestId(`${kind}-submit-button`);
    await expectSingleSend(submit, () => submit.click());
    await expect(submit).toBeEnabled();
  });
}

test("adding an address sends one request", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-address").click();
  await page.getByTestId("address-name-input").fill("Cold");
  await page.getByTestId("address-input").fill("bc1qexample");
  const save = page.getByTestId("address-dialog-save");
  // Both clicks in one task, before the test can see the button disabled
  await expectSingleSend(save, () =>
    save.evaluate((button) => {
      button.click();
      button.click();
    })
  );
  await expect(save).toBeEnabled();
  await expect(page.getByTestId("address-dialog")).toContainText("Nope");
});

test("editing an address names the original record", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("bc1qstored-edit-button").click();
  await page.getByTestId("address-name-input").fill(" Renamed ");
  await page.getByTestId("address-dialog-save").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].data).toMatchObject({
    collectionName: "Stored",
    address: "bc1qstored",
    name: "Renamed",
  });
  expect(sent[0].data).not.toHaveProperty("actual");
  expect(sent[0].data).not.toHaveProperty("expect");
});

for (const { open, save, cancel, name, fields, message } of [
  {
    open: "Savings-add-address",
    save: "address-dialog-save",
    cancel: "address-dialog-cancel",
    name: "address-name-input",
    fields: { "address-input": "bc1qexample" },
    message: "Address added successfully",
  },
  {
    open: "Savings-add-extended-key",
    save: "extended-key-submit-button",
    cancel: "extended-key-cancel-button",
    name: "extended-key-name-input",
    fields: { "extended-key-key-input": "xpubExample" },
    message: "Extended key added successfully",
  },
  {
    open: "Savings-add-descriptor",
    save: "descriptor-submit-button",
    cancel: "descriptor-cancel-button",
    name: "descriptor-name-input",
    fields: { "descriptor-input": "pkh(xpubExample/0/*)" },
    message: "Descriptor added successfully",
  },
]) {
  test(`a cancelled ${open} save leaves the reopened dialog alone`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId(open).click();
    await page.getByTestId(name).fill("First");
    for (const [testId, value] of Object.entries(fields)) {
      await page.getByTestId(testId).fill(value);
    }
    await page.getByTestId(save).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.getByTestId(cancel).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.getByTestId(open).click();
    await page.getByTestId(name).fill("Second");
    sent[0].reply({ success: true });
    await expect(page.getByText(message)).toBeVisible();
    // Longer than the dialog's fade, so a wrong close would have finished
    await page.waitForTimeout(500);
    await expect(page.getByTestId(name)).toHaveValue("Second");
    await expect(page.getByTestId(save)).toBeEnabled();
  });
}
