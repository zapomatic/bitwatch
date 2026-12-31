import { expect, test } from "@playwright/test";

const collections = {
  Savings: { addresses: [], extendedKeys: [], descriptors: [] },
};
const mutations = [
  "addAddress",
  "addExtendedKey",
  "addDescriptor",
  "editCollection",
  "saveConfig",
  "saveIntegrations",
];

// Holds every mutation's reply until the test sends it
let sent;

test.beforeEach(async ({ page }) => {
  sent = [];
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, data, id } = JSON.parse(message);
      const reply = (response) =>
        socket.send(JSON.stringify({ ack: id, data: response }));
      if (mutations.includes(event)) sent.push({ event, data, reply });
      else if (event === "client") {
        reply({ websocketState: "CONNECTED", apiState: "GOOD" });
      } else if (event === "getConfig") reply({});
      else if (event === "getIntegrations") {
        reply({ telegram: { hasToken: false, chatId: "" } });
      } else if (event === "requestState") {
        socket.send(
          JSON.stringify({ event: "updateState", data: { collections } })
        );
      }
    });
  });
});

const fill = async (page, fields) => {
  for (const [testId, value] of Object.entries(fields)) {
    await page.getByTestId(testId).fill(value);
  }
};

const expectSent = async (event, data) => {
  await expect.poll(() => sent.map((request) => request.event)).toEqual([event]);
  expect(sent[0].data).toMatchObject(data);
};

// Enter presses a form's first submit button, so no other button may be one
const expectOneSubmitButton = (page) =>
  expect(page.locator('form button:not([type="button"])')).toHaveCount(1);

const dialogs = [
  {
    name: "address",
    open: "Savings-add-address",
    dialog: "address-dialog",
    fields: { "address-name-input": "Cold", "address-input": "bc1qcold" },
    enterIn: ["address-name-input", "address-input", "address-notify-chatid-input"],
    event: "addAddress",
    data: { collectionName: "Savings", name: "Cold", address: "bc1qcold" },
  },
  {
    name: "extended key",
    open: "Savings-add-extended-key",
    dialog: "extended-key-dialog",
    fields: {
      "extended-key-name-input": "Wallet",
      "extended-key-key-input": "xpubWallet",
    },
    enterIn: [
      "extended-key-name-input",
      "extended-key-path-input",
      "extended-key-gap-input",
      "extended-key-notify-chatid-input",
    ],
    event: "addExtendedKey",
    data: { name: "Wallet", key: "xpubWallet", derivationPath: "m/0" },
  },
  {
    name: "descriptor",
    open: "Savings-add-descriptor",
    dialog: "descriptor-dialog",
    fields: {
      "descriptor-name-input": "Vault",
      "descriptor-input": "pkh(xpubVault/0/*)",
    },
    enterIn: [
      "descriptor-input",
      "descriptor-skip-input",
      "descriptor-notify-chatid-input",
    ],
    event: "addDescriptor",
    data: { name: "Vault", descriptor: "pkh(xpubVault/0/*)" },
  },
  {
    name: "collection notification",
    open: "Savings-notify-button",
    dialog: "Savings-notify-dialog",
    fields: { "Savings-notify-chatid-input": "12345" },
    enterIn: ["Savings-notify-chatid-input"],
    event: "editCollection",
    data: { notify: { chatId: "12345" } },
  },
];

for (const { name, open, dialog, fields, enterIn, event, data } of dialogs) {
  for (const field of enterIn) {
    test(`Enter in ${field} saves the ${name} dialog`, async ({ page }) => {
      await page.goto("/");
      await page.getByTestId(open).click();
      await fill(page, fields);
      await expectOneSubmitButton(page);
      await page.getByTestId(field).press("Enter");
      await expectSent(event, data);
      sent[0].reply({ success: true });
      await expect(page.getByTestId(dialog)).toBeHidden();
    });
  }
}

test("Enter again while an address is being saved sends nothing more", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-address").click();
  await fill(page, dialogs[0].fields);
  await page.getByTestId("address-input").press("Enter");
  await page.getByTestId("address-input").press("Enter");
  await expect(page.getByTestId("address-dialog-save")).toBeDisabled();
  sent[0].reply({ error: "Nope" });
  await expect(page.getByTestId("address-dialog-save")).toBeEnabled();
  expect(sent).toHaveLength(1);
});

// The browser's own check of `min` would block the save without this message
test("Enter with a bad count shows the dialog's own message", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-descriptor").click();
  await fill(page, {
    "descriptor-name-input": "Vault",
    "descriptor-input": "pkh(xpubVault/0/*)",
    "descriptor-gap-input": "-1",
  });
  await page.getByTestId("descriptor-gap-input").press("Enter");
  await expect(page.getByTestId("descriptor-dialog").getByRole("alert")).toHaveText(
    "Gap Limit must be a whole number of 0 or more"
  );
  expect(sent).toHaveLength(0);
});

test("Enter on a highlighted derivation path picks it, and the next Enter saves", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-extended-key").click();
  await fill(page, {
    "extended-key-name-input": "Wallet",
    "extended-key-key-input": "xpubWallet",
  });
  const path = page.getByTestId("extended-key-path-input");
  await path.click();
  await path.press("ArrowUp");
  await expect(page.getByRole("listbox")).toBeVisible();
  const last = page.getByRole("option").last();
  await expect(last).toHaveAttribute("aria-selected", "true");
  await path.press("Enter");
  await expect(path).toHaveValue("m/86'/0'/0'/1");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(page.getByTestId("extended-key-dialog")).toBeVisible();
  expect(sent).toHaveLength(0);

  await path.press("Enter");
  await expectSent("addExtendedKey", { derivationPath: "m/86'/0'/0'/1" });
});

test("Enter on a typed derivation path closes the list, and the next Enter saves", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-extended-key").click();
  await fill(page, dialogs[1].fields);
  const path = page.getByTestId("extended-key-path-input");
  await path.fill("m/1");
  await expect(page.getByRole("listbox")).toBeVisible();
  await path.press("Enter");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(path).toHaveValue("m/1");
  expect(sent).toHaveLength(0);

  await path.press("Enter");
  await expectSent("addExtendedKey", { derivationPath: "m/1" });
});

test("Enter on a derivation path that is not in the list saves at once", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("Savings-add-extended-key").click();
  await fill(page, dialogs[1].fields);
  const path = page.getByTestId("extended-key-path-input");
  await path.clear();
  await path.pressSequentially("m/7");
  await expect(page.getByRole("listbox")).toBeHidden();
  await path.press("Enter");
  await expectSent("addExtendedKey", { derivationPath: "m/7" });
});

for (const [width, height] of [
  [1280, 720],
  [375, 812],
]) {
  test(`the extended key dialog scrolls above its buttons at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.getByTestId("Savings-add-extended-key").click();
    const save = page.getByTestId("extended-key-submit-button");
    const chatId = page.getByTestId("extended-key-notify-chatid-input");
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(chatId).not.toBeInViewport();
    const before = await save.boundingBox();
    await chatId.scrollIntoViewIfNeeded();
    await expect(chatId).toBeInViewport({ ratio: 1 });
    await expect(save).toBeInViewport({ ratio: 1 });
    expect(await save.boundingBox()).toEqual(before);
  });
}

test("Enter in a Configuration field saves what was typed", async ({ page }) => {
  await page.goto("/config");
  await expect(page.getByTestId("save-configuration")).toBeEnabled();
  await fill(page, { "config-api": "http://node.local:3006" });
  await expectOneSubmitButton(page);
  await page.getByTestId("config-api").press("Enter");
  // Neither preset button was pressed: both would replace the endpoint
  await expectSent("saveConfig", { api: "http://node.local:3006" });
});

for (const field of ["#telegram-token", "#telegram-chatid"]) {
  test(`Enter in ${field} saves Integrations without clearing a field`, async ({
    page,
  }) => {
    await page.goto("/integrations");
    await expect(page.getByTestId("save-integrations")).toBeEnabled();
    await page.locator("#telegram-token").fill("123:token");
    await page.locator("#telegram-chatid").fill("12345");
    await expectOneSubmitButton(page);
    await page.locator(field).press("Enter");
    await expectSent("saveIntegrations", {
      telegram: { token: "123:token", chatId: "12345" },
    });
  });
}
