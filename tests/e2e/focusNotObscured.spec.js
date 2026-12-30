import { expect, test } from "@playwright/test";

const amounts = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const monitor = {
  chain_in: "auto-accept",
  chain_out: "alert",
  mempool_in: "auto-accept",
  mempool_out: "alert",
};

// Enough rows that the Watch List scrolls at every tested size
const collections = {
  Savings: {
    addresses: Array.from({ length: 12 }, (_, i) => ({
      address: `savings${i}`,
      name: `Savings ${i}`,
      actual: amounts,
      expect: amounts,
      monitor,
    })),
  },
};

const acks = {
  client: { websocketState: "CONNECTED", apiState: "GOOD" },
  getConfig: {},
  getIntegrations: { telegram: { hasToken: true, chatId: "12345" } },
};

const openPage = async (page, path) => {
  await page.routeWebSocket("**/ws", (ws) => {
    ws.onMessage((message) => {
      const { event, id } = JSON.parse(message);
      if (acks[event]) ws.send(JSON.stringify({ ack: id, data: acks[event] }));
      if (event === "requestState") {
        ws.send(JSON.stringify({ event: "updateState", data: { collections } }));
      }
    });
  });
  await page.goto(path);
};

// The focus ring reaches this many pixels past a control (theme.css)
const ring = 4;

// Presses the key until focus comes back to a control it has already visited,
// checking the layout at every stop. Returns the names of the visited controls.
const tabThrough = async (page, key) => {
  await page.evaluate(() => {
    window.visited = new Set();
  });
  const names = [];
  const obscured = [];

  for (let press = 0; press < 300; press++) {
    await page.keyboard.press(key);
    const stop = await page.evaluate(() => {
      const element = document.activeElement;
      // Focus passes through the document itself between the last and first stop
      if (element === document.body) return null;
      if (window.visited.has(element)) return { repeated: true };
      window.visited.add(element);

      const rect = (node) => node.getBoundingClientRect();
      const header = rect(document.querySelector("header"));
      const footer = rect(document.querySelector("footer"));
      const { top, bottom } = rect(element);
      return {
        name:
          element.dataset.testid ||
          element.getAttribute("aria-label") ||
          element.id ||
          element.textContent,
        inMain: !!element.closest("main"),
        top,
        bottom,
        headerTop: header.top,
        headerBottom: header.bottom,
        footerTop: footer.top,
        footerBottom: footer.bottom,
        viewportHeight: window.innerHeight,
        overflowing: ["header", "main", "footer"].filter((selector) => {
          const { scrollWidth, clientWidth } = document.querySelector(selector);
          return scrollWidth > clientWidth;
        }),
      };
    });
    if (!stop) continue;
    if (stop.repeated) {
      expect(obscured, `controls obscured while pressing ${key}`).toEqual([]);
      return names;
    }

    names.push(stop.name);
    expect(stop.headerTop).toBeGreaterThanOrEqual(-1);
    expect(stop.footerBottom).toBeLessThanOrEqual(stop.viewportHeight + 1);
    expect(stop.overflowing).toEqual([]);
    if (
      stop.inMain &&
      (stop.top < stop.headerBottom + ring || stop.bottom > stop.footerTop - ring)
    ) {
      obscured.push(
        `${stop.name}: ${stop.top}-${stop.bottom}, visible ${stop.headerBottom}-${stop.footerTop}`
      );
    }
  }
  throw new Error(`${key} never returned to a visited control`);
};

const pages = [
  {
    path: "/",
    // A collection with addresses expands on its own
    ready: (page) =>
      expect(page.getByTestId("savings11-delete-button")).toBeVisible(),
    reaches: ["savings0-delete-button", "savings11-delete-button"],
    minimum: 30,
  },
  {
    path: "/config",
    ready: (page) => expect(page.getByTestId("save-configuration")).toBeEnabled(),
    reaches: ["config-apiDelay", "config-update-all-addresses", "save-configuration"],
    minimum: 15,
  },
  {
    path: "/integrations",
    ready: (page) => expect(page.getByTestId("save-integrations")).toBeEnabled(),
    reaches: ["telegram-chatid", "telegram-link-preview", "save-integrations"],
    minimum: 10,
  },
];

for (const [width, height] of [
  [640, 400],
  [375, 812],
  [1280, 800],
]) {
  for (const { path, ready, reaches, minimum } of pages) {
    test(`focus on ${path} stays between header and footer at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openPage(page, path);
      await ready(page);

      // Only <main> scrolls. Checked before any tooltip opens, because one that
      // fades out while its anchor scrolls away can briefly widen the document.
      const documentOverflow = await page.evaluate(() => {
        const root = document.documentElement;
        return [
          root.scrollWidth - root.clientWidth,
          root.scrollHeight - root.clientHeight,
        ];
      });
      expect(documentOverflow).toEqual([0, 0]);

      for (const key of ["Tab", "Shift+Tab"]) {
        const names = await tabThrough(page, key);
        expect(names.length).toBeGreaterThanOrEqual(minimum);
        expect(names).toEqual(expect.arrayContaining(reaches));
      }
    });
  }
}
