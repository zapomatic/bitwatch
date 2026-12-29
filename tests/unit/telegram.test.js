import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import TelegramBot from "node-telegram-bot-api";
import memory from "../../server/lib/memory.js";
import telegram from "../../server/lib/telegram.js";
import saveIntegrations from "../../server/io/saveIntegrations.js";

const nodeEnv = process.env.NODE_ENV;
let calls;
let handlers;

beforeEach(() => {
  delete process.env.NODE_ENV;
  memory.db = { telegram: { token: "123:fake", chatId: "1" }, collections: {} };
  calls = [];
  handlers = {};
  const fake = (name, impl) =>
    mock.method(TelegramBot.prototype, name, function (...args) {
      calls.push(name);
      return impl.apply(this, args);
    });
  fake("getMe", async () => ({}));
  // never resolves, like a long first poll: init must not wait for it
  fake("startPolling", () => new Promise(() => {}));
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

test("returns an error for a wrong token without polling", async () => {
  TelegramBot.prototype.getMe.mock.mockImplementation(async () => {
    throw Object.assign(new Error("401 Unauthorized"), {
      response: { statusCode: 401 },
    });
  });

  const result = await telegram.init(true);

  assert.equal(result.success, false);
  assert.match(result.error, /Invalid Telegram token/);
  assert.ok(!calls.includes("startPolling"));
});

test("does not blame the token when Telegram is unreachable", async () => {
  TelegramBot.prototype.getMe.mock.mockImplementation(async () => {
    throw new Error("ENOTFOUND");
  });

  const result = await telegram.init(true);

  assert.match(result.error, /Couldn't reach Telegram/);
});

test("saving reports a refused test message as a bot not started", async () => {
  mock.method(memory, "saveDb", () => true);
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async () => {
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
  assert.deepEqual(cleared, { success: true });
});

test("survives a failed reply to /start or a plain message", async () => {
  await telegram.init();
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async () => {
    throw new Error("network down");
  });
  const start = Object.keys(handlers).find((key) => key.startsWith("^\\/start"));

  await handlers[start]({ chat: { id: 2 }, text: "/start" });
  await handlers.message({ chat: { id: 2 }, text: "hello" });
});

test("confirms handled updates before discarding a bot", async () => {
  const getUpdates = mock.method(
    TelegramBot.prototype,
    "getUpdates",
    async () => []
  );
  TelegramBot.prototype.startPolling.mock.mockImplementation(function () {
    this._polling = {
      isPolling: () => false,
      options: { params: { offset: 42 } },
    };
    return Promise.resolve();
  });
  await telegram.init();

  await telegram.cleanup();

  assert.deepEqual(getUpdates.mock.calls[0].arguments, [
    { offset: 42, limit: 1, timeout: 0 },
  ]);
});

const telegramError = (statusCode, description) =>
  new TelegramBot.errors.TelegramError(`${statusCode} ${description}`, {
    statusCode,
    body: { ok: false, error_code: statusCode, description },
  });

test("a chat rejected with 400 or 403 does not disconnect the bot", async () => {
  await telegram.init();
  const sent = [];
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async (chatId) => {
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
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async (chatId) => {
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
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async () => {
    throw new Error("socket hang up");
  });

  assert.equal(await telegram.sendMessage("alert", "2"), false);
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async () => ({}));
  // bot is now marked disconnected until the reconnect succeeds
  assert.equal(await telegram.sendMessage("alert"), false);
});

test("a 403 on the startup test message still fails init", async () => {
  TelegramBot.prototype.sendMessage.mock.mockImplementation(async () => {
    throw telegramError(403, "Forbidden: bot was blocked by the user");
  });

  assert.deepEqual(await telegram.init(true), {
    success: false,
    error:
      "Telegram couldn't message that chat. Open your bot, press Start, then save again.",
  });
});
