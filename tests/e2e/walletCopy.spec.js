import { expect, test } from "@playwright/test";

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const monitor = {
  chain_in: "auto-accept",
  chain_out: "alert",
  mempool_in: "auto-accept",
  mempool_out: "alert",
};

const collections = {
  Savings: {
    addresses: [
      {
        address: "bc1qerror",
        name: "Savings 0",
        actual: null,
        expect: amounts,
        monitor,
        error: true,
        errorMessage: "Rate limit exceeded (429). Retrying later.",
      },
    ],
    extendedKeys: [
      { name: "Old key", key: "xpubOld", derivationPath: "m/84'/0'/0'/0", addresses: [] },
    ],
    descriptors: [
      { name: "Old descriptor", descriptor: "wpkh(xpubOld/0/*)", addresses: [] },
    ],
  },
};

const LEGACY_WARNING = "with a path other than m/44";
const EDIT_KEY_CAPTION =
  "Changing these settings updates all existing derived addresses for this extended key.";
const EDIT_DESCRIPTOR_CAPTION =
  "Changing these settings updates all existing derived addresses for this descriptor.";

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") {
        const data = { websocketState: "CONNECTED", apiState: "GOOD" };
        socket.send(JSON.stringify({ ack: id, data }));
      }
      if (event === "requestState") {
        socket.send(JSON.stringify({ event: "updateState", data: { collections } }));
      }
    });
  });
  await page.goto("/");
  await expect(page.getByTestId("Savings-name")).toBeVisible();
});

test("a plain xpub with a path other than BIP44/49/84/86 warns about legacy addresses", async ({
  page,
}) => {
  await page.getByTestId("Savings-add-extended-key").click();
  const dialog = page.getByTestId("extended-key-dialog");
  await page.getByTestId("extended-key-key-input").fill(" xpubNew");
  const path = page.getByTestId("extended-key-path-input");

  await path.fill("m/0");
  await expect(dialog.getByText(LEGACY_WARNING)).toBeVisible();

  await path.fill("m/1");
  await expect(dialog.getByText(LEGACY_WARNING)).toBeVisible();

  await path.fill("m/84'/0'/0'/0");
  await expect(dialog.getByText(LEGACY_WARNING)).toHaveCount(0);
});

test("the edit-mode caption shows for an existing extended key and descriptor only", async ({
  page,
}) => {
  await page.getByTestId("Savings-add-extended-key").click();
  await expect(page.getByTestId("extended-key-dialog")).toBeVisible();
  await expect(page.getByText(EDIT_KEY_CAPTION)).toHaveCount(0);
  await page.getByTestId("extended-key-cancel-button").click();
  await expect(page.getByTestId("extended-key-dialog")).toBeHidden();

  await page.getByTestId("Savings-add-descriptor").click();
  await expect(page.getByTestId("descriptor-dialog")).toBeVisible();
  await expect(page.getByText(EDIT_DESCRIPTOR_CAPTION)).toHaveCount(0);
  await page.getByTestId("descriptor-cancel-button").click();
  await expect(page.getByTestId("descriptor-dialog")).toBeHidden();

  await page.getByTestId("xpubOld-edit-button").click();
  await expect(page.getByTestId("extended-key-dialog")).toBeVisible();
  await expect(page.getByText(EDIT_KEY_CAPTION)).toBeVisible();
  await page.getByTestId("extended-key-cancel-button").click();
  await expect(page.getByTestId("extended-key-dialog")).toBeHidden();

  await page.getByTestId("wpkh(xpubOld/0/*)-edit-button").click();
  await expect(page.getByTestId("descriptor-dialog")).toBeVisible();
  await expect(page.getByText(EDIT_DESCRIPTOR_CAPTION)).toBeVisible();
});

test("a balance error with an errorMessage is named by that message alone", async ({
  page,
}) => {
  const warning = page.getByRole("button", {
    name: "Rate limit exceeded (429). Retrying later.",
    exact: true,
  });
  await expect(warning.first()).toBeVisible();
  await expect(warning.first()).toHaveAccessibleName(
    "Rate limit exceeded (429). Retrying later."
  );
  await expect(
    page.getByRole("button", { name: "Failed to fetch balance: Rate limit exceeded (429). Retrying later." })
  ).toHaveCount(0);
});
