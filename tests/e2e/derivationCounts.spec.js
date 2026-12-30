import { expect, test } from "@playwright/test";

// Saved without counts, as older and imported entries can be
const collections = {
  Savings: {
    addresses: [],
    extendedKeys: [
      { name: "Old key", key: "xpubOld", derivationPath: "m/0", addresses: [] },
    ],
    descriptors: [
      { name: "Old descriptor", descriptor: "pkh(xpubOld/0/*)", addresses: [] },
    ],
  },
};

const dialogs = [
  {
    kind: "extended-key",
    add: "Savings-add-extended-key",
    edit: "xpubOld-edit-button",
    events: ["addExtendedKey", "editExtendedKey"],
    required: {
      "extended-key-name-input": "New",
      "extended-key-key-input": "xpubNew",
    },
  },
  {
    kind: "descriptor",
    add: "Savings-add-descriptor",
    edit: "pkh(xpubOld/0/*)-edit-button",
    events: ["addDescriptor", "editDescriptor"],
    required: {
      "descriptor-name-input": "New",
      "descriptor-input": "pkh(xpubNew/0/*)",
    },
  },
];

let sent;

test.beforeEach(async ({ page }) => {
  sent = [];
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, data, id } = JSON.parse(message);
      const reply = (response) =>
        socket.send(JSON.stringify({ ack: id, data: response }));
      if (event === "client") {
        reply({ websocketState: "CONNECTED", apiState: "GOOD" });
      } else if (event === "requestState") {
        socket.send(
          JSON.stringify({ event: "updateState", data: { collections } })
        );
      } else {
        sent.push({ event, data });
        if (id !== undefined) reply({});
      }
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
});

const payload = async (event) => {
  await expect.poll(() => sent.map((m) => m.event)).toContain(event);
  return sent.find((m) => m.event === event).data;
};

for (const { kind, add, edit, events, required } of dialogs) {
  test(`${kind} count fields can be cleared, and a blank one is not saved`, async ({
    page,
  }) => {
    await page.getByTestId(add).click();
    const dialog = page.getByTestId(`${kind}-dialog`);
    for (const [testId, value] of Object.entries(required)) {
      await page.getByTestId(testId).fill(value);
    }
    const submit = page.getByTestId(`${kind}-submit-button`);

    for (const [field, label, valid] of [
      ["gap", "Gap Limit", "0"],
      ["initial", "Initial Addresses", "10"],
      ["skip", "Skip", "3"],
    ]) {
      const input = page.getByTestId(`${kind}-${field}-input`);
      await input.fill("");
      await expect(input).toHaveValue("");
      await submit.click();
      await expect(dialog.getByRole("alert")).toContainText(
        `${label} must be a whole number`
      );
      // Text the browser cannot read as a number counts as blank
      await input.pressSequentially("-");
      await submit.click();
      await expect(dialog.getByRole("alert")).toContainText(label);
      await input.fill(valid);
      await expect(dialog.getByRole("alert")).toBeHidden();
    }
    expect(sent.map((m) => m.event)).not.toContain(events[0]);

    await submit.click();
    expect(await payload(events[0])).toMatchObject({
      gapLimit: 0,
      initialAddresses: 10,
      skip: 3,
    });
  });

  test(`${kind} saved without counts is edited with the defaults`, async ({
    page,
  }) => {
    await page.getByTestId(edit).click();
    await expect(page.getByTestId(`${kind}-gap-input`)).toHaveValue("2");
    await expect(page.getByTestId(`${kind}-initial-input`)).toHaveValue("5");
    await expect(page.getByTestId(`${kind}-skip-input`)).toHaveValue("0");
    await page.getByTestId(`${kind}-submit-button`).click();
    expect(await payload(events[1])).toMatchObject({
      gapLimit: 2,
      initialAddresses: 5,
      skip: 0,
    });
  });
}
