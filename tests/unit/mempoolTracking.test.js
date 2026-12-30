import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";
import deleteItem from "../../server/io/delete.js";
import editAddress from "../../server/io/editAddress.js";
import socketIO from "../../server/io/index.js";
import logger from "../../server/lib/logger.js";
import memory from "../../server/lib/memory.js";
import mempool from "../../server/lib/mempool.js";
import queue from "../../server/lib/queue/index.js";

// Behaves like Mempool: each list replaces the last, and a list over the cap
// is answered with an error and tracks nothing
const startMempool = async (t, maxTracked, basePath = "") => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  const paths = [];
  t.after(async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  const lists = [];
  server.on("connection", (socket, req) => {
    paths.push(req.url);
    socket.on("message", (data) => {
      const addresses = JSON.parse(data)["track-addresses"];
      if (!addresses) return;
      lists.push(addresses);
      if (addresses.length > maxTracked) {
        socket.send(
          JSON.stringify({
            "track-addresses-error": `too many addresses requested, this connection supports tracking a maximum of ${maxTracked} addresses`,
          })
        );
      }
      server.emit("list");
    });
    socket.send(JSON.stringify({ mempoolInfo: {} }));
  });

  await once(server, "listening");
  const waitForLists = async (count) => {
    const signal = globalThis.AbortSignal.timeout(3000);
    while (lists.length < count) await once(server, "list", { signal });
    return lists;
  };
  const send = async (message) => {
    for (const socket of server.clients) socket.send(JSON.stringify(message));
    await delay(100);
  };
  return {
    wss: server,
    lists,
    paths,
    waitForLists,
    send,
    api: `http://127.0.0.1:${server.address().port}${basePath}`,
  };
};

const setup = async (t, maxTracked) => {
  const server = await startMempool(t, maxTracked);
  const record = (address) => ({ address, name: address, trackWebsocket: true });
  memory.db = {
    api: server.api,
    collections: {
      wallet: {
        addresses: [record("first")],
        extendedKeys: [{ name: "key", addresses: [record("second")] }],
      },
    },
  };
  t.mock.method(memory, "saveDb", () => true);
  queue.items = [{ address: "waiting", collectionName: "wallet" }];
  const io = new EventEmitter();
  socketIO.io = io; // the queue reports its state here
  mempool.reconnect(io); // closes the previous test's connection
  return { server, io };
};

const transactions = (address) => ({
  "multi-address-transactions": {
    [address]: { mempool: [{ txid: "new" }], confirmed: [], removed: [] },
  },
});

const queued = () => queue.items.map(({ address }) => address);

test("both addresses are tracked and re-checked ahead of the queue", async (t) => {
  const { server, io } = await setup(t, 2);
  assert.deepEqual(await server.waitForLists(1), [["first", "second"]]);

  await server.send(transactions("second"));
  await server.send(transactions("second"));
  assert.deepEqual(queued(), ["second", "waiting"]);
  assert.equal(queue.items[0].extendedKeyName, "key");

  await editAddress({
    io,
    data: {
      collectionName: "wallet",
      address: "first",
      name: "first",
      monitor: {},
      trackWebsocket: false,
    },
  });
  assert.deepEqual((await server.waitForLists(2))[1], ["second"]);
});

test("a transaction message sends one update, and a block none", async (t) => {
  const { server, io } = await setup(t, 2);
  await server.waitForLists(1);
  const sent = [];
  io.on("updateState", (state) => sent.push(state));
  const block = t.mock.method(logger, "block");

  await server.send({
    "multi-address-transactions": { first: {}, second: {} },
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].collections, memory.db.collections);
  assert.equal(sent[0].queueLength, 3);

  await server.send(transactions("unknown"));
  await server.send({ block: { height: 900000, extras: { pool: "x" } } });
  await server.send({ block: {} });
  assert.equal(sent.length, 1);
  assert.deepEqual(
    block.mock.calls.map((call) => call.arguments[0]),
    ["New block: 900000", "New block: unknown"]
  );
});

test("a server cap of one keeps one address live", async (t) => {
  const { server } = await setup(t, 1);
  assert.deepEqual(await server.waitForLists(2), [["first", "second"], ["first"]]);

  // The cap is remembered, so an unchanged selection is not sent again
  assert.equal(mempool.updateTrackedAddresses(), true);
  await delay(100);
  assert.equal(server.lists.length, 2);

  memory.db.collections.wallet.addresses[0].trackWebsocket = false;
  mempool.updateTrackedAddresses();
  assert.deepEqual((await server.waitForLists(3))[2], ["second"]);
});

test("deleting a key untracks only addresses with no remaining tracked copy", async (t) => {
  const { server, io } = await setup(t, 3);
  await server.waitForLists(1);

  const { collections } = memory.db;
  const key = collections.wallet.extendedKeys[0];
  collections.backup = { addresses: [{ ...key.addresses[0] }] };
  key.addresses.push({ address: "third", trackWebsocket: true });
  mempool.updateTrackedAddresses();
  assert.deepEqual((await server.waitForLists(2))[1], ["first", "second", "third"]);

  assert.deepEqual(
    await deleteItem({ data: { collectionName: "wallet", extendedKeyName: "key" }, io }),
    { success: true }
  );
  assert.deepEqual((await server.waitForLists(3))[2], ["first", "second"]);
});

test("an address saved in uppercase Bech32 is tracked and re-checked", async (t) => {
  const { server } = await setup(t, 3);
  await server.waitForLists(1);

  const lower = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  const upper = lower.toUpperCase();
  memory.db.collections.wallet.addresses.push({
    address: upper,
    trackWebsocket: true,
  });
  mempool.updateTrackedAddresses();
  assert.deepEqual((await server.waitForLists(2))[1], ["first", lower, "second"]);

  await server.send(transactions(lower));
  assert.deepEqual(queued(), [upper, "waiting"]);
});

test("a fresh install's sample collections do not take the one live slot", async (t) => {
  const server = await startMempool(t, 1);
  const sample = JSON.parse(
    readFileSync(new URL("../../server/db.sample.json", import.meta.url), "utf8")
  );
  const userAddress = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  memory.db = {
    api: server.api,
    collections: {
      ...sample.collections,
      mine: { addresses: [{ address: userAddress, trackWebsocket: true }], extendedKeys: [] },
    },
  };
  t.mock.method(memory, "saveDb", () => true);
  const io = new EventEmitter();
  socketIO.io = io;
  mempool.reconnect(io); // closes the previous test's connection

  assert.deepEqual((await server.waitForLists(1))[0], [userAddress]);
});

const connectTo = async (t, basePath) => {
  const server = await startMempool(t, 3, basePath);
  memory.db = { api: server.api, collections: {} };
  t.mock.method(memory, "saveDb", () => true);
  const io = new EventEmitter();
  socketIO.io = io;
  const connected = once(server.wss, "connection");
  mempool.reconnect(io); // closes the previous test's connection
  await connected;
  await delay(50);
  return server;
};

test("a subpath endpoint opens the websocket under its base path", async (t) => {
  const server = await connectTo(t, "/mempool");
  assert.deepEqual(server.paths, ["/mempool/api/v1/ws"]);
});

test("a root endpoint opens the websocket at /api/v1/ws", async (t) => {
  const server = await connectTo(t, "");
  assert.deepEqual(server.paths, ["/api/v1/ws"]);
});
