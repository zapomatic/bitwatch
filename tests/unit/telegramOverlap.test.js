import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
// not mocked below, so it still lets pending promises run
import { setImmediate as flush } from "node:timers/promises";
import TelegramClient from "../../server/lib/telegramClient.js";
import memory from "../../server/lib/memory.js";
import telegram from "../../server/lib/telegram.js";
import saveIntegrations from "../../server/io/saveIntegrations.js";

const nodeEnv = process.env.NODE_ENV;
let polling; // bots that are currently polling
let connecting; // resolvers for getMe calls that have not answered yet
let handlers;
let sent;

// Answer every getMe, including those made by connects that were waiting.
const answerAll = async () => {
  await flush();
  while (connecting.length) {
    connecting.shift()({});
    await flush();
  }
};

const assertOneBotSendsOneAlert = async () => {
  assert.equal(polling.size, 1);
  sent.length = 0;
  assert.equal(
    await telegram.notifyBalanceChange("addr", {}, "collection", "name"),
    true
  );
  assert.equal(sent.length, 1);
};

beforeEach(() => {
  delete process.env.NODE_ENV;
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  memory.db = { telegram: { token: "123:fake", chatId: "1" }, collections: {} };
  mock.method(memory, "saveDb", () => true);
  polling = new Set();
  connecting = [];
  handlers = {};
  sent = [];
  const fake = (name, impl) =>
    mock.method(TelegramClient.prototype, name, impl);
  fake("getMe", () => new Promise((resolve) => connecting.push(resolve)));
  fake("startPolling", async function () {
    polling.add(this);
  });
  fake("isPolling", function () {
    return polling.has(this);
  });
  fake("stopPolling", async function () {
    polling.delete(this);
  });
  fake("onText", () => {});
  fake("on", (event, handler) => {
    handlers[event] = handler;
  });
  fake("sendMessage", async (_chatId, message) => {
    sent.push(message);
    return {};
  });
});

afterEach(async () => {
  await telegram.cleanup();
  mock.timers.reset();
  mock.restoreAll();
  process.env.NODE_ENV = nodeEnv;
});

test("a second init during a slow connect leaves one bot polling", async () => {
  const first = telegram.init(true);
  await flush();
  const second = telegram.init(true);
  await answerAll();

  assert.deepEqual(await first, { success: true });
  assert.deepEqual(await second, { success: true });
  await assertOneBotSendsOneAlert();
});

test("a save during an automatic reconnect leaves one bot polling", async () => {
  const started = telegram.init();
  await answerAll();
  await started;
  handlers.polling_error(new Error("network down"));
  mock.timers.tick(5000);
  await flush();
  assert.equal(connecting.length, 1); // the reconnect is waiting on getMe

  const save = saveIntegrations({
    data: { telegram: { token: "123:fake", chatId: "1" } },
  });
  await answerAll();

  assert.deepEqual(await save, { success: true, hasToken: true });
  await assertOneBotSendsOneAlert();
});

test("clearing the settings during a connect leaves no bot running", async () => {
  // no test message, as at startup: its failure would also stop the bot
  const first = telegram.init();
  await flush();
  const cleared = saveIntegrations({ data: { telegram: { token: "" } } });
  await answerAll();
  await first;

  assert.deepEqual(await cleared, { success: true, hasToken: false });
  assert.equal(polling.size, 0);
});

test("a slow clear does not overwrite settings saved while it waits", async () => {
  const first = telegram.init();
  await flush();
  const cleared = saveIntegrations({ data: { telegram: { token: "" } } });
  const saved = saveIntegrations({
    data: { telegram: { token: "456:new", chatId: "2" } },
  });
  await answerAll();
  await Promise.all([first, cleared, saved]);

  assert.deepEqual(memory.db.telegram, { token: "456:new", chatId: "2" });
  await assertOneBotSendsOneAlert();
});
