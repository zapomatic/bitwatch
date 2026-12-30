import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import TelegramClient from "../../server/lib/telegramClient.js";

const TOKEN = "12345:fake-secret-token";

async function setup(t, reply) {
  const calls = [];
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const contentType = req.headers["content-type"];
      const body = Buffer.concat(chunks);
      const data = contentType.startsWith("multipart/form-data;")
        ? await new globalThis.Response(body, {
            headers: { "content-type": contentType },
          }).formData()
        : JSON.parse(body.toString());
      const call = { method: req.method, url: req.url, data, time: performance.now() };
      calls.push(call);
      reply(call, res);
    } catch (error) {
      res.destroy(error);
    }
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  const bot = new TelegramClient(TOKEN, {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  });
  t.after(async () => {
    try {
      await bot.stopPolling();
    } finally {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
  });
  return { bot, calls };
}

function ok(res, result) {
  res.end(JSON.stringify({ ok: true, result }));
}

function fail(res, status, description) {
  res.writeHead(status);
  res.end(JSON.stringify({ ok: false, error_code: status, description }));
}

test("constructs an idle client and sends getMe and HTML messages over HTTP", { timeout: 3000 }, async (t) => {
  const user = { id: 12345, username: "bitwatch_bot" };
  const sent = { message_id: 7 };
  const timeout = t.mock.method(AbortSignal, "timeout");
  const { bot, calls } = await setup(t, ({ url }, res) => {
    ok(res, url.endsWith("/getMe") ? user : sent);
  });
  assert.equal(bot.isPolling(), false);
  await bot.confirmUpdates();
  assert.deepEqual(calls, []);

  assert.deepEqual(await bot.getMe(), user);
  assert.deepEqual(await bot.sendMessage("42", "<b>⚡ café</b>", { parse_mode: "HTML" }), sent);
  assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args), [[30_000], [30_000]]);
  assert.deepEqual(calls.map(({ method, url, data }) => ({ method, url, data })), [
    { method: "POST", url: `/bot${TOKEN}/getMe`, data: {} },
    {
      method: "POST",
      url: `/bot${TOKEN}/sendMessage`,
      data: { chat_id: "42", text: "<b>⚡ café</b>", parse_mode: "HTML" },
    },
  ]);
});

test("uploads a JSON file and a named in-memory backup as multipart", { timeout: 3000 }, async (t) => {
  const { bot, calls } = await setup(t, (_call, res) => ok(res, { message_id: 9 }));
  const dir = await mkdtemp(join(tmpdir(), "bitwatch-telegram-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "db.json");
  const content = '{"note":"café"}';
  await writeFile(file, content);

  for (const [document, filename] of [[file, "db.json"], [Buffer.from(content), "bitwatch-backup.json"]]) {
    assert.deepEqual(await bot.sendDocument(42, document, { caption: "📦 backup", filename }), { message_id: 9 });
    const { method, url, data } = calls.at(-1);
    assert.equal(method, "POST");
    assert.equal(url, `/bot${TOKEN}/sendDocument`);
    assert.equal(data.get("chat_id"), "42");
    assert.equal(data.get("caption"), "📦 backup");
    const attachment = data.get("document");
    assert.equal(attachment.name, filename);
    assert.equal(attachment.type, "application/json");
    assert.equal(await attachment.text(), content);
  }
});

test("reports Telegram, malformed response and transport errors without leaking the token", { timeout: 3000 }, async (t) => {
  const { bot } = await setup(t, ({ url, data }, res) => {
    if (url.endsWith("/getMe")) return fail(res, 401, `Unauthorized: ${TOKEN}`);
    if (data.text === "denied") return fail(res, 400, `Chat missing: ${encodeURIComponent(TOKEN)}`);
    if (data.text === "malformed") return res.end(`proxy error for /bot${TOKEN}/sendMessage`);
    res.destroy();
  });

  function checkError(call, code, status, description) {
    return assert.rejects(call, (error) => {
      assert.equal(error.code, code);
      assert.equal(error.response?.statusCode, status);
      assert.equal(error.response?.body?.description, description);
      assert.match(error.message, new RegExp(`^${code}: `));
      assert.ok(!error.stack.includes(TOKEN));
      assert.ok(!JSON.stringify(error).includes(TOKEN));
      assert.equal(error.cause, undefined);
      return true;
    });
  }

  await checkError(bot.getMe(), "ETELEGRAM", 401, "Unauthorized: [redacted]");
  await checkError(bot.sendMessage(42, "denied"), "ETELEGRAM", 400, "Chat missing: [redacted]");
  await checkError(bot.sendMessage(42, "malformed"), "EPARSE", 200);
  await checkError(bot.sendMessage(42, "disconnect"), "EFATAL");
});

test("dispatches all text matches after message events, advances the offset and cancels a long poll", { timeout: 5000 }, async (t) => {
  const command = { chat: { id: 42 }, text: "/address café" };
  const plain = { chat: { id: 42 }, text: "hello" };
  const photo = { chat: { id: 42 }, photo: [{ file_id: "photo" }] };
  const secondPoll = Promise.withResolvers();
  const disconnected = Promise.withResolvers();
  const { bot, calls } = await setup(t, ({ data }, res) => {
    if (data.timeout === 0) return ok(res, []);
    if (data.offset === 0) {
      return ok(res, [
        { update_id: 40, message: command },
        { update_id: 41, message: plain },
        { update_id: 42, message: photo },
        { update_id: 43, edited_message: command },
      ]);
    }
    res.once("close", disconnected.resolve);
    secondPoll.resolve();
  });
  const events = [];
  bot.on("message", (message) => events.push(["message", message]));
  bot.onText(/^\/address (.+)$/, (message, [, query]) => events.push(["address", message, query]));
  bot.onText(/^\/\w+/, (message, [match]) => events.push(["command", message, match]));
  bot.on("polling_error", (error) => events.push(["error", error]));

  const polling = bot.startPolling();
  assert.equal(bot.isPolling(), true);
  assert.equal(bot.startPolling(), polling);
  await secondPoll.promise;
  await bot.stopPolling();
  await disconnected.promise;
  assert.equal(bot.isPolling(), false);
  await bot.confirmUpdates();

  assert.deepEqual(events, [
    ["message", command], ["address", command, "café"], ["command", command, "/address"],
    ["message", plain], ["message", photo],
  ]);
  assert.ok(calls[1].time - calls[0].time >= 285);
  assert.deepEqual(calls.map(({ url, data }) => [url, data]), [
    [`/bot${TOKEN}/getUpdates`, { offset: 0, timeout: 10 }],
    [`/bot${TOKEN}/getUpdates`, { offset: 44, timeout: 10 }],
    [`/bot${TOKEN}/getUpdates`, { offset: 44, limit: 1, timeout: 0 }],
  ]);
});

test("a poll conflict deletes the webhook and retries before dispatching messages", { timeout: 3000 }, async (t) => {
  const message = { chat: { id: 42 }, text: "hello" };
  let polls = 0;
  const { bot, calls } = await setup(t, ({ url }, res) => {
    if (url.endsWith("/deleteWebhook")) return ok(res, true);
    if (polls++ === 0) return fail(res, 409, "Webhook is active");
    ok(res, [{ update_id: 1, message }]);
  });
  const errors = [];
  bot.on("polling_error", (error) => errors.push(error));
  const received = once(bot, "message");
  bot.startPolling();
  assert.deepEqual(await received, [message]);
  await bot.stopPolling();
  assert.deepEqual(errors, []);
  assert.deepEqual(calls.map(({ url, data }) => [url, data]), [
    [`/bot${TOKEN}/getUpdates`, { offset: 0, timeout: 10 }],
    [`/bot${TOKEN}/deleteWebhook`, {}],
    [`/bot${TOKEN}/getUpdates`, { offset: 0, timeout: 10 }],
  ]);
});

test("a second conflict emits a sanitized polling error after one retry", { timeout: 3000 }, async (t) => {
  const { bot, calls } = await setup(t, ({ url }, res) => {
    if (url.endsWith("/deleteWebhook")) return ok(res, true);
    fail(res, 409, `Conflict at /bot${TOKEN}/getUpdates`);
  });
  const failed = once(bot, "polling_error");
  bot.startPolling();
  const [error] = await failed;
  await bot.stopPolling();
  assert.equal(error.code, "ETELEGRAM");
  assert.equal(error.message, "ETELEGRAM: 409 Conflict at /bot[redacted]/getUpdates");
  assert.equal(error.response.statusCode, 409);
  assert.equal(calls.length, 3);
});
