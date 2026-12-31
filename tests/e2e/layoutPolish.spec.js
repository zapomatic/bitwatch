import { expect, test } from "@playwright/test";

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const changed = { ...amounts, chain_in: 1000 };

const populated = {
  Savings: {
    addresses: [
      {
        address: "savings0",
        name: "Savings 0",
        actual: changed,
        expect: amounts,
        monitor: {
          chain_in: "alert",
          chain_out: "alert",
          mempool_in: "alert",
          mempool_out: "alert",
        },
      },
    ],
    extendedKeys: [
      {
        name: "Key",
        key: "xpubKey",
        derivationPath: "m/0",
        addresses: [
          {
            address: "xpub0",
            name: "Key 0",
            actual: amounts,
            expect: amounts,
            monitor: {
              chain_in: "alert",
              chain_out: "alert",
              mempool_in: "alert",
              mempool_out: "alert",
            },
          },
        ],
      },
    ],
    descriptors: [],
  },
};

const openApp = async (
  page,
  { collections = {}, websocketState = "CONNECTED", apiState = "GOOD", queueLength = 0 } = {}
) => {
  const status = { websocketState, apiState, queueLength };
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (event === "client") ws.send(JSON.stringify({ ack: id, data: status }));
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections, ...status } }));
      }
    });
  });
  await page.goto("/");
};

// Opens the Integrations page with the given saved config and records saves.
const openIntegrations = async (page, telegram) => {
  const saves = [];
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const request = JSON.parse(message);
      if (request.event === "client") {
        ws.send(JSON.stringify({ ack: request.id, data: { websocketState: "CONNECTED", apiState: "GOOD" } }));
      }
      if (request.event === "getIntegrations") {
        ws.send(JSON.stringify({ ack: request.id, data: { telegram } }));
      }
      if (request.event === "saveIntegrations") {
        saves.push(request.data);
        ws.send(JSON.stringify({ ack: request.id, data: { success: true } }));
      }
    });
  });
  await page.goto("/Integrations");
  await expect(page.locator("#telegram-link-target")).toBeVisible();
  return saves;
};

// Outer height of each toolbar control, read in the page's own coordinates
const toolbarHeights = (page) =>
  Promise.all(
    [
      page.getByRole("button", { name: "Export", exact: true }),
      page.getByRole("button", { name: "Import", exact: true }),
      page.getByTestId("refresh-all-balances"),
      page.getByTestId("display-unit-toggle"),
      page.getByTestId("new-collection-button"),
    ].map(async (locator) => (await locator.boundingBox()).height)
  );

test.describe("header and toolbar at desktop size", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the header logo has at least 8px before the Bitwatch title", async ({ page }) => {
    await openApp(page, { collections: populated });
    const logo = await page.locator("header img").boundingBox();
    // The h1 box is wider than its text, to leave room for the link's focus ring
    const title = await page.locator("h1 a").boundingBox();
    expect(title.x - (logo.x + logo.width)).toBeGreaterThanOrEqual(8);
  });

  test("toolbar buttons share one height in both display units", async ({ page }) => {
    await openApp(page, { collections: populated });
    await expect(page.getByTestId("display-unit-toggle")).toBeVisible();
    const toggle = page.getByTestId("display-unit-toggle");
    for (let i = 0; i < 2; i++) {
      const heights = await toolbarHeights(page);
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
      await toggle.click();
    }
  });

  test("disabled Add button keeps dark text", async ({ page }) => {
    await openApp(page, { collections: populated });
    await page.getByTestId("new-collection-button").click();
    const add = page.getByRole("button", { name: "Add Collection" });
    await expect(add).toBeDisabled();
    await expect(add).toHaveClass(/crystal-button-primary/);
    const color = await add.evaluate((el) => window.getComputedStyle(el).color);
    const [r, g, b] = color.match(/\d+/g).map(Number);
    expect(r + g + b).toBeLessThan(120);
  });

  test("the accept balance changes button uses the success colour", async ({ page }) => {
    await openApp(page, { collections: populated });
    await expect(page.getByTestId("savings0-accept-button")).toHaveCSS(
      "color",
      "rgb(123, 255, 160)"
    );
  });

  test("the footer keeps a gap between the status group and the credit", async ({ page }) => {
    await openApp(page, { collections: populated, websocketState: "DISCONNECTED", apiState: "BACKOFF", queueLength: 12 });
    await expect(page.getByText("API: BACKOFF (12)")).toBeVisible();
    for (const width of [900, 920, 950]) {
      await page.setViewportSize({ width, height: 800 });
      const [group, credit] = await page
        .locator("footer > *")
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
      const sameRow = credit.y < group.y + group.height && credit.y + credit.height > group.y;
      if (sameRow) {
        expect(credit.x - (group.x + group.width)).toBeGreaterThanOrEqual(16);
      } else {
        expect(credit.y).toBeGreaterThanOrEqual(group.y + group.height);
      }
    }
  });

  test("page content ends above the footer at every width", async ({ page }) => {
    await openApp(page, { collections: populated, websocketState: "DISCONNECTED", apiState: "BACKOFF", queueLength: 12 });
    await expect(page.getByText("API: BACKOFF (12)")).toBeVisible();
    for (const width of [900, 920, 950, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const { main, content, footer } = await page.evaluate(() => {
        const main = document.querySelector("main");
        main.scrollTop = main.scrollHeight;
        return {
          main: main.getBoundingClientRect().bottom,
          content: main.firstElementChild.getBoundingClientRect().bottom,
          footer: document.querySelector("footer").getBoundingClientRect().top,
        };
      });
      expect(main).toBeLessThanOrEqual(footer);
      expect(content).toBeLessThanOrEqual(footer);
    }
  });

  test("the nested subtable margin is reduced on small screens", async ({ page }) => {
    await openApp(page, { collections: populated });
    const wrapper = page
      .getByTestId("xpubKey-expanded")
      .locator(".address-subtable")
      .locator("..");
    await expect(wrapper).toHaveCSS("margin-left", "8px");
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(wrapper).toHaveCSS("margin-left", "4px");
  });

  test("no scroll cue when the table does not overflow", async ({ page }) => {
    await openApp(page, { collections: populated });
    await expect(page.getByTestId("savings0-accept-button")).toBeVisible();
    const overflow = await page
      .locator(".scrollable-container")
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("narrow phones", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the expanded table advertises horizontal overflow with edge shadows", async ({ page }) => {
    await openApp(page, { collections: populated });
    const container = page.locator(".scrollable-container").first();
    await expect(container).toBeVisible();
    const style = await container.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return {
        attachment: cs.backgroundAttachment,
        images: cs.backgroundImage.match(/linear-gradient/g)?.length ?? 0,
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    expect(style.overflow).toBeGreaterThan(0);
    expect(style.images).toBe(4);
    expect(style.attachment).toBe("local, local, scroll, scroll");
  });
});

for (const width of [375, 320]) {
  test(`the link target select shows its default option untruncated at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openIntegrations(page, { linkTarget: "api" });
    const fit = await page.locator("#telegram-link-target").evaluate((select) => {
      const cs = window.getComputedStyle(select);
      const probe = document.createElement("span");
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font-family:${cs.fontFamily};font-size:${cs.fontSize};font-weight:${cs.fontWeight};letter-spacing:${cs.letterSpacing}`;
      probe.textContent = select.options[select.selectedIndex].text;
      document.body.append(probe);
      const text = probe.getBoundingClientRect().width;
      probe.remove();
      // The native arrow takes roughly 20px inside the select
      const available =
        select.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20;
      return { text, available };
    });
    expect(fit.text).toBeLessThanOrEqual(fit.available);
  });
}

test("Show link previews is disabled for plain text links and its saved value is kept", async ({ page }) => {
  const saves = await openIntegrations(page, { linkTarget: "none", linkPreview: true });
  const preview = page.getByTestId("telegram-link-preview");
  await expect(preview).toBeChecked();
  await expect(preview).toBeDisabled();

  await page.locator("#telegram-link-target").selectOption("public");
  await expect(preview).toBeEnabled();
  await page.locator("#telegram-link-target").selectOption("none");
  await expect(preview).toBeDisabled();

  await page.getByRole("button", { name: "Save Integrations" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].telegram.linkPreview).toBe(true);
  expect(saves[0].telegram.linkTarget).toBe("none");
});

test("the Clear buttons use the standard crystal button style", async ({ page }) => {
  await openIntegrations(page, { chatId: "123" });
  const clear = page.getByRole("button", { name: /^Clear / });
  await expect(clear).toHaveCount(2);
  for (const button of await clear.all()) {
    await expect(button).toHaveClass(/crystal-button/);
    await expect(button).not.toHaveClass(/MuiButton-outlined/);
  }
  // The token is not set, so only the chat ID's button is enabled
  await expect(clear.last()).toHaveCSS("color", "rgb(255, 255, 255)");
});
