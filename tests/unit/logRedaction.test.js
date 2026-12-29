import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import socketIO from "../../server/io/index.js";
import memory from "../../server/lib/memory.js";
import queue from "../../server/lib/queue/index.js";
import telegram from "../../server/lib/telegram.js";

const xpub =
  "xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmz";
const token = "123456789:test-secret-telegram-token";

test("debug logging never writes keys, descriptors or the Telegram token", async (t) => {
  const lines = [];
  for (const method of ["log", "error"]) {
    t.mock.method(console, method, (...args) => lines.push(args.join(" ")));
  }
  t.mock.method(memory, "saveDb", () => true);
  t.mock.method(telegram, "init", async () => ({ success: true }));
  // Keep the queue from calling the API
  queue.items.push = () => 0;
  memory.db = { debugLogging: true, collections: {}, monitor: {} };

  const handlers = {};
  const server = createServer();
  socketIO.init(server);
  const { io } = socketIO;
  t.after(() => io.close());
  const socket = {
    id: "test",
    handshake: { address: "127.0.0.1" },
    emit: () => {},
    on: (event, handler) => (handlers[event] = handler),
  };
  io.listeners("connection")[0](socket);

  const monitor = {
    chain_in: "alert",
    chain_out: "alert",
    mempool_in: "alert",
    mempool_out: "alert",
  };
  const send = async (event, data) => {
    let result;
    await handlers[event](data, (value) => (result = value));
    assert.equal(result.error, undefined, `${event}: ${result.error}`);
  };

  await send("addExtendedKey", {
    collectionName: "keys",
    name: "savings",
    key: xpub,
    derivationPath: "m/0",
    initialAddresses: 1,
    monitor,
  });
  const descriptor = `pkh(${xpub}/0/*)`;
  await send("addDescriptor", {
    collectionName: "descriptors",
    name: "spending",
    descriptor,
    initialAddresses: 1,
    monitor,
  });
  await send("saveIntegrations", { telegram: { token, chatId: "42" } });

  const output = lines.join("\n");
  assert.ok(!output.includes(xpub), "full extended key in log");
  assert.ok(!output.includes(token), "Telegram token in log");
  assert.match(output, /socket\.on addExtendedKey: collection keys, fields/);
  assert.match(output, /socket\.on addDescriptor: collection descriptors/);
  assert.match(output, /socket\.on saveIntegrations: .*fields telegram/);
  assert.match(output, /keys\/savings as xpub6CUG\.\.\.DVmz/);
});
