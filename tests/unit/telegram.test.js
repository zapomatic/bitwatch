import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import TelegramClient from "../../server/lib/telegramClient.js";
import memory from "../../server/lib/memory.js";
import telegram from "../../server/lib/telegram.js";
import saveIntegrations from "../../server/io/saveIntegrations.js";
import resolveNotifyChatId from "../../server/lib/resolveNotifyChatId.js";

const nodeEnv = process.env.NODE_ENV;
let calls;
let handlers;

beforeEach(() => {
  delete process.env.NODE_ENV;
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  memory.db = { telegram: { token: "123:fake", chatId: "1" }, collections: {} };
  calls = [];
  handlers = {};
  const fake = (name, impl) =>
    mock.method(TelegramClient.prototype, name, function (...args) {
      calls.push(name);
      return impl.apply(this, args);
    });
  fake("getMe", async () => ({}));
  // never resolves, like a long first poll: init must not wait for it
  fake("startPolling", () => new Promise(() => {}));
  fake("stopPolling", async () => {});
  fake("onText", (pattern, handler) => {
    handlers[pattern.source] = handler;
  });
  fake("on", (event, handler) => {
    handlers[event] = handler;
  });
  fake("sendMessage", async () => ({}));
});

afterEach(async () => {
  await telegram.cleanup();
  mock.timers.reset();
  mock.restoreAll();
  process.env.NODE_ENV = nodeEnv;
});

test("attaches all handlers before polling, and polls before the test message", async () => {
  assert.deepEqual(await telegram.init(true), { success: true });

  const polling = calls.indexOf("startPolling");
  assert.ok(polling > calls.lastIndexOf("onText"));
  assert.ok(polling > calls.lastIndexOf("on"));
  assert.ok(polling < calls.indexOf("sendMessage"));
  assert.ok(handlers.message && handlers.polling_error);
});

const getMeCalls = () => TelegramClient.prototype.getMe.mock.callCount();
const telegramError = (statusCode, description) =>
  Object.assign(new Error(`${statusCode} ${description}`), {
    code: "ETELEGRAM",
    response: { statusCode, body: { description } },
  });

for (const status of [401, 404]) {
  test(`returns an invalid-token error for HTTP ${status} without retrying`, async () => {
    TelegramClient.prototype.getMe.mock.mockImplementation(async () => {
      throw telegramError(status, "Invalid token");
    });

    const result = await telegram.init(true);
    mock.timers.tick(60000);
    await flush();

    assert.equal(result.success, false);
    assert.match(result.error, /Invalid Telegram token/);
    assert.ok(!calls.includes("startPolling"));
    assert.equal(getMeCalls(), 1);
  });
}

test("polling errors stop the failing bot and keep the first reconnect deadline", async () => {
  await telegram.init();
  const pollingError = handlers.polling_error;
  const [{ this: failingBot }] = TelegramClient.prototype.startPolling.mock.calls;
  pollingError(new Error("network down"));
  assert.equal(TelegramClient.prototype.stopPolling.mock.calls[0].this, failingBot);
  assert.equal(await telegram.sendMessage("alert"), false);

  mock.timers.tick(4999);
  pollingError(new Error("duplicate error"));
  assert.equal(getMeCalls(), 1);
  mock.timers.tick(1);
  await flush();
  assert.equal(getMeCalls(), 2);

  pollingError(new Error("old poller"));
  mock.timers.tick(10000);
  await flush();
  assert.equal(getMeCalls(), 2);
  assert.equal(await telegram.sendMessage("alert"), true);
});

test("a connected bot makes no getMe calls while idle", async () => {
  await telegram.init();
  assert.equal(getMeCalls(), 1);

  mock.timers.tick(5 * 60 * 1000);
  await flush();
  assert.equal(getMeCalls(), 1);
  assert.equal(await telegram.sendMessage("alert"), true);
});

test("transient failures keep retrying at a capped delay and successful validation resets it", async () => {
  TelegramClient.prototype.getMe.mock.mockImplementation(async () => {
    throw new Error("network down");
  });
  assert.equal((await telegram.init()).success, false);

  const retryDelays = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 60];
  for (const [index, seconds] of retryDelays.entries()) {
    mock.timers.tick(seconds * 1000 - 1);
    await flush();
    assert.equal(getMeCalls(), index + 1);
    mock.timers.tick(1);
    await flush();
    assert.equal(getMeCalls(), index + 2);
  }

  TelegramClient.prototype.getMe.mock.mockImplementation(async () => ({}));
  mock.timers.tick(60000);
  await flush();
  assert.equal(getMeCalls(), retryDelays.length + 2);
  assert.equal(await telegram.sendMessage("alert"), true);

  handlers.polling_error(new Error("network down again"));
  mock.timers.tick(5000);
  await flush();
  assert.equal(getMeCalls(), retryDelays.length + 3);
  assert.equal(await telegram.sendMessage("alert"), true);
});

test("a failed save cancels a reconnect already waiting behind it", async () => {
  const { promise, resolve } = Promise.withResolvers();
  TelegramClient.prototype.sendMessage.mock.mockImplementation(() => promise);
  const saving = telegram.init(true);
  try {
    await flush();
    assert.equal(TelegramClient.prototype.sendMessage.mock.callCount(), 1);

    handlers.polling_error(new Error("network down"));
    mock.timers.tick(5000);
    await flush();
    assert.equal(getMeCalls(), 1);
  } finally {
    resolve(null);
  }
  assert.equal((await saving).success, false);
  await flush();
  assert.equal(getMeCalls(), 1);
  assert.equal(await telegram.sendMessage("alert"), false);
});

test("does not blame the token when Telegram is unreachable", async () => {
  TelegramClient.prototype.getMe.mock.mockImplementation(async () => {
    throw new Error("ENOTFOUND");
  });

  const result = await telegram.init(true);

  assert.match(result.error, /Couldn't reach Telegram/);
});

test("saving reports a refused test message as a bot not started", async () => {
  mock.method(memory, "saveDb", () => true);
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async () => {
    throw new Error("403 Forbidden");
  });

  const result = await saveIntegrations({
    data: { telegram: { token: "123:fake", chatId: "1" } },
  });

  assert.equal(
    result.error,
    "Telegram couldn't message that chat. Open your bot, press Start, then save again."
  );
});

test("saving only a token or only a chat ID says Telegram is off", async () => {
  mock.method(memory, "saveDb", () => true);

  for (const config of [{ token: "123:fake" }, { token: "", chatId: "1" }]) {
    const result = await saveIntegrations({ data: { telegram: config } });
    assert.match(result.warning, /Telegram stays off/);
  }
  const cleared = await saveIntegrations({ data: { telegram: { token: "" } } });
  assert.deepEqual(cleared, { success: true, hasToken: false });
});

test("survives a failed reply to /start or a plain message", async () => {
  await telegram.init();
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async () => {
    throw new Error("network down");
  });
  const start = Object.keys(handlers).find((key) => key.startsWith("^\\/start"));

  await handlers[start]({ chat: { id: 2 }, text: "/start" });
  await handlers.message({ chat: { id: 2 }, text: "hello" });
});

test("/start names Integrations and the Watch List and says which saves send a test", async () => {
  await telegram.init();
  const start = Object.keys(handlers).find((key) => key.startsWith("^\\/start"));
  await handlers[start]({ chat: { id: 5 }, text: "/start" });
  await flush();
  const text = TelegramClient.prototype.sendMessage.mock.calls.at(-1).arguments[1];
  assert.match(text, /Paste it on the Integrations page for the global chat ID, or on the Watch List/);
  assert.match(text, /Click Save\. The Integrations page sends a test message; a Watch List override does not/);
  assert.match(text, /<code>5<\/code>/);
  assert.match(text, /Current status: ❌ Not configured/);
});

test("confirms handled updates before discarding a bot", async () => {
  const cleanupCalls = [];
  mock.method(TelegramClient.prototype, "isPolling", () => true);
  mock.method(TelegramClient.prototype, "stopPolling", async () => {
    cleanupCalls.push("stop");
  });
  mock.method(TelegramClient.prototype, "confirmUpdates", async () => {
    cleanupCalls.push("confirm");
  });
  await telegram.init();

  await telegram.cleanup();

  assert.deepEqual(cleanupCalls, ["stop", "confirm"]);
});

test("a chat rejected with 400 or 403 does not disconnect the bot", async () => {
  await telegram.init();
  const sent = [];
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async (chatId) => {
    sent.push(String(chatId));
    if (String(chatId) === "2") {
      throw telegramError(403, "Forbidden: bot was blocked by the user");
    }
    return {};
  });

  assert.equal(await telegram.sendMessage("alert", "2"), false);
  assert.equal(await telegram.sendMessage("alert", "1"), true);
  assert.deepEqual(sent, ["2", "1"]);
  // no replacement bot was created
  assert.equal(calls.filter((name) => name === "getMe").length, 1);
});

test("an invalid chat ID (400) does not start a reconnect loop", async () => {
  await telegram.init();
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async (chatId) => {
    if (String(chatId) === "bogus") {
      throw telegramError(400, "Bad Request: chat not found");
    }
    return {};
  });

  assert.equal(await telegram.sendMessage("alert", "bogus"), false);
  assert.equal(await telegram.sendMessage("alert"), true);
});

test("a network error still disconnects and schedules a reconnect", async () => {
  await telegram.init();
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async () => {
    throw new Error("socket hang up");
  });

  assert.equal(await telegram.sendMessage("alert", "2"), false);
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async () => ({}));
  // bot is now marked disconnected until the reconnect succeeds
  assert.equal(await telegram.sendMessage("alert"), false);
});

test("a 403 on the startup test message still fails init", async () => {
  TelegramClient.prototype.sendMessage.mock.mockImplementation(async () => {
    throw telegramError(403, "Forbidden: bot was blocked by the user");
  });

  assert.deepEqual(await telegram.init(true), {
    success: false,
    error:
      "Telegram couldn't message that chat. Open your bot, press Start, then save again.",
  });
});

test("resolveNotifyChatId trims saved IDs and falls past blank ones", () => {
  const levels = [" 2 ", "3\n", " 4", "5 "];
  const resolve = ([addr, parent, collection, global]) => {
    memory.db = {
      telegram: { chatId: global },
      collections: { Cold: { notify: { chatId: collection } } },
    };
    return resolveNotifyChatId({
      addr: { notify: { chatId: addr } },
      parentItem: { notify: { chatId: parent } },
      collectionName: "Cold",
    });
  };
  for (const [index, expected] of ["2", "3", "4", "5", null].entries()) {
    const chatIds = levels.map((chatId, level) => (level < index ? "  " : chatId));
    assert.equal(resolve(chatIds), expected);
  }
});

test("/start and admin commands recognize a chat whose saved ID is padded", async () => {
  memory.db = {
    telegram: { token: "123:fake", chatId: " 1 " },
    collections: { Cold: { addresses: [], notify: { chatId: "\t2 " } } },
  };
  await telegram.init();
  const handler = (command) =>
    handlers[Object.keys(handlers).find((key) => key.startsWith(`^\\/${command}`))];
  const reply = async (command, id) => {
    await handler(command)({ chat: { id }, text: `/${command}` });
    await flush();
    return TelegramClient.prototype.sendMessage.mock.calls.at(-1).arguments[1];
  };

  for (const id of [1, 2]) {
    assert.match(await reply("start", id), /✅ Configured/);
  }
  assert.doesNotMatch(await reply("help", 1), /only available/);
});

test("the global chat ID is trimmed when sending, and blank means not configured", async () => {
  memory.db.telegram.chatId = " 1 ";
  await telegram.init();
  assert.equal(await telegram.sendMessage("alert"), true);
  assert.equal(
    await telegram.notifyBalanceChange("addr", { chain_in: 1 }, "Cold", "Vault"),
    true
  );
  assert.deepEqual(
    TelegramClient.prototype.sendMessage.mock.calls.map((call) => call.arguments[0]),
    ["1", "1"]
  );

  memory.db.telegram.chatId = "   ";
  assert.equal(await telegram.sendMessage("alert"), false);
  assert.equal((await telegram.init()).error, "Missing token or chat ID");
});
