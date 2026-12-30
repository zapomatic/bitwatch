import { test, expect } from "@playwright/test";

// Browsers send no change event when the same file is picked twice, but
// setInputFiles always does, so the cleared input value is what we assert.
const pick = (page, content) =>
  page.locator("#import-file").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });

const storedState = (page) =>
  page.evaluate(() =>
    JSON.parse(window.localStorage.getItem("bitwatch_expanded_collections"))
  );

const storeState = (page, state) =>
  page.evaluate((value) => {
    window.localStorage.setItem(
      "bitwatch_expanded_collections",
      JSON.stringify(value)
    );
  }, state);

const request = (page, event, data) =>
  page.evaluate(
    (args) =>
      new Promise((resolve) => window.socketIO.emit(...args, resolve)),
    [event, data]
  );

const addCollections = async (page, names) => {
  for (const collectionName of names) {
    await request(page, "addCollection", { collectionName });
    await expect(page.getByTestId(`${collectionName}-name`)).toBeVisible();
  }
};

// Other specs share this server
test.afterEach(async ({ page }) => {
  if (page.url() === "about:blank") return;
  for (const collectionName of ["Retained", "Replaced"]) {
    await request(page, "delete", { collectionName });
  }
});

test("import reports a malformed file and lets it be picked again", async ({
  page,
}) => {
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto("/");
  const input = page.locator("#import-file");
  const dialog = page.getByRole("dialog");

  for (const [content, message] of [
    ['{"collections": {', "This file is not valid JSON."],
    ['{"collections": {}}', "This will overwrite all existing collections."],
    ['{"collections": []}', "Invalid file format. Expected a collections object."],
    [
      '{"collections": {"Bad": {"addresses": [], "extendedKeys": {}}}}',
      "Invalid collection structure for Bad",
    ],
    [
      '{"collections": {"Bad": {"addresses": [], "descriptors": {}}}}',
      "Invalid collection structure for Bad",
    ],
  ]) {
    await pick(page, content);
    await expect(dialog).toContainText(message);
    await expect(input).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  }

  expect(
    consoleErrors.filter((text) => text.includes("validateDOMNesting"))
  ).toEqual([]);
});

test("successful import prunes expanded state for replaced collections", async ({
  page,
}) => {
  await page.goto("/");
  await addCollections(page, ["Retained", "Replaced"]);
  await storeState(page, { Retained: true, Replaced: false });
  await pick(
    page,
    JSON.stringify({ collections: { Retained: { addresses: [] } } })
  );

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => storedState(page))
    .toEqual({ Retained: true });
});

test("failed import leaves expanded state unchanged", async ({ page }) => {
  const original = { Retained: true, Replaced: false };
  await page.goto("/");
  await addCollections(page, ["Retained", "Replaced"]);
  await storeState(page, original);
  await pick(
    page,
    JSON.stringify({
      collections: { Invalid: { addresses: [], descriptors: [{}] } },
    })
  );

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(
    page.getByText("Invalid descriptor structure in collection Invalid")
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => storedState(page))
    .toEqual(original);
});

test("a collection deleted or replaced on another device is forgotten", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  await addCollections(page, ["Retained", "Replaced"]);
  const otherDevice = await browser.newContext({ baseURL });
  const other = await otherDevice.newPage();
  await other.goto("/");
  await expect(other.getByTestId("Replaced-name")).toBeVisible();
  await storeState(other, { Retained: true, Replaced: false });

  await request(page, "delete", { collectionName: "Replaced" });
  await expect.poll(() => storedState(other)).toEqual({ Retained: true });

  await request(page, "importCollections", { collections: {} });
  await expect.poll(() => storedState(other)).toEqual({});
  await otherDevice.close();
});

test("an update during a rename keeps the new name's state", async ({
  page,
}) => {
  const collections = { Before: { addresses: [] } };
  let server;
  let rename;
  const push = (state) =>
    server.send(
      JSON.stringify({ event: "updateState", data: { collections: state } })
    );
  await page.routeWebSocket("**/ws", (socket) => {
    server = socket;
    socket.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "requestState") push(collections);
      if (event === "editCollection") rename = id;
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("Before-name")).toBeVisible();
  await storeState(page, { Before: true });

  await page.getByTestId("Before-edit").click();
  await page.getByTestId("Before-edit-input").fill("After");
  await page.getByTestId("Before-edit-input").press("Enter");
  await expect.poll(() => rename).toBeDefined();

  // Sent before the server handled the rename. The new row shows it arrived.
  push({ ...collections, Unrelated: { addresses: [] } });
  await expect(page.getByTestId("Unrelated-name")).toBeVisible();
  expect(await storedState(page)).toEqual({ Before: true, After: true });

  push({ After: { addresses: [] } });
  server.send(JSON.stringify({ ack: rename, data: { success: true } }));
  await expect(page.getByTestId("notification")).toBeVisible();
  expect(await storedState(page)).toEqual({ After: true });
  // Nothing was created on the real server
  await page.goto("about:blank");
});
