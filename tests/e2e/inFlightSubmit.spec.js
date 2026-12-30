import { expect, test } from "@playwright/test";

const collections = { Savings: { addresses: [] } };
const mutations = ["addCollection", "delete", "importCollections", "saveConfig", "addExtendedKey", "addDescriptor", "saveIntegrations"];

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
      if (mutations.includes(event)) sent.push({ event, reply });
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

test("confirming an import sends one request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
  await page.locator("#import-file").setInputFiles({
    name: "collections.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ collections })),
  });
  const confirm = page.getByRole("button", { name: "Import", exact: true }).last();
  await expectSingleSend(confirm, () => confirm.click());
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(sent).toHaveLength(1);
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
