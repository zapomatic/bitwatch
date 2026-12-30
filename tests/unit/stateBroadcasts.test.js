import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { WebSocket } from "ws";
import { connect, listen, waitForMessage } from "./helpers/websocket.js";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-broadcast-"));
process.env.DATA_DIR = dataDir;
// run.js only refills the queue outside test mode
delete process.env.NODE_ENV;

const { default: memory } = await import("../../server/lib/memory.js");
const { default: socketIO } = await import("../../server/io/index.js");
const { default: queue } = await import("../../server/lib/queue/index.js");
const { default: runQueue } = await import("../../server/lib/queue/run.js");
const { default: createWsServer } = await import("../../server/lib/wsServer.js");
const { default: clientState } = await import("../../server/io/client.js");
const { default: requestState } = await import("../../server/io/requestState.js");
const { default: logger } = await import("../../server/lib/logger.js");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const records = (prefix, count) =>
  Array.from({ length: count }, (_, i) => ({
    address: `${prefix}${i}`,
    name: `${prefix}${i}`,
    expect: {},
    actual: null,
  }));

const setup = (t, collections, settings = {}) => {
  const originalDb = memory.db;
  const originalIo = socketIO.io;
  const emitted = [];
  memory.db = { ...originalDb, apiDelay: 100, ...settings, collections };
  memory.state.apiState = "UNKNOWN";
  queue.items = [];
  queue.lastProcessedTime = 0;
  socketIO.io = { emit: (event, state) => emitted.push(state) };
  t.mock.method(memory, "saveDb", () => true);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => {
    memory.db = originalDb;
    socketIO.io = originalIo;
    queue.items = [];
  });
  return emitted;
};

test("nothing is serialized while no browser is connected", async (t) => {
  const server = createServer();
  const io = createWsServer(server, { onConnection: () => {} });
  const url = await listen(server);
  let serialized = 0;
  const data = { toJSON: () => ++serialized };

  io.emit("updateState", data);
  assert.equal(serialized, 0);

  await connect(t, url);
  io.emit("updateState", data);
  assert.equal(serialized, 1);
  // Registered after connect's cleanup, which has to close the client first
  t.after(() => new Promise((resolve) => server.close(resolve)));
});

test("refilling several collections sends one update", async (t) => {
  const emitted = setup(
    t,
    {
      a: { addresses: records("a", 2) },
      b: { addresses: records("b", 2) },
      c: { addresses: records("c", 2) },
    },
    { apiParallelLimit: 0 } // queue the addresses without checking them
  );

  await runQueue();

  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].queueLength, 6);
  assert.equal("queue" in emitted[0], false);
});

test("a parallel batch sends one update after all of its checks", async (t) => {
  const responses = [];
  const server = createServer((req, res) => responses.push(res));
  const url = (await listen(server)).replace(/^ws:(.*)\/ws$/, "http:$1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const addresses = records("a", 3);
  const emitted = setup(
    t,
    { a: { addresses } },
    { api: url, apiParallelLimit: 3 }
  );

  const pass = runQueue();
  while (responses.length < 3) await setImmediate();
  assert.equal(emitted.length, 1, "only the refill has been sent");
  for (const res of responses) {
    res.end(JSON.stringify({ chain_stats: {} }));
  }
  await pass;

  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].apiState, "GOOD");
  assert.equal(emitted[1].queueLength, 0);
  assert.ok(addresses.every((record) => record.actual && !record.queued));
});

test("a later batch of the same pass sends only its own update", async (t) => {
  const server = createServer((req, res) =>
    res.end(JSON.stringify({ chain_stats: {} }))
  );
  const url = (await listen(server)).replace(/^ws:(.*)\/ws$/, "http:$1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const emitted = setup(
    t,
    { a: { addresses: records("a", 6) } },
    { api: url, apiParallelLimit: 3 }
  );

  await runQueue();
  // The delay between API calls would wait on the mocked timers
  queue.lastProcessedTime = 0;
  await runQueue();

  assert.deepEqual(
    emitted.map((state) => state.queueLength),
    [6, 3, 0]
  );
});

test("a batch of only removed addresses still sends the queue length", async (t) => {
  const emitted = setup(
    t,
    { a: { addresses: records("a", 1) } },
    { apiParallelLimit: 2 }
  );
  queue.items = [
    { address: "gone0", collectionName: "a" },
    { address: "gone1", collectionName: "a" },
    { address: "gone2", collectionName: "a" },
  ];

  await runQueue();

  assert.deepEqual(
    emitted.map((state) => state.queueLength),
    [1]
  );
});

test("with no addresses, one update is sent and then nothing", async (t) => {
  const emitted = setup(t, { empty: { addresses: [] } });
  memory.state.apiState = "ERROR";
  const logs = ["info", "debug", "processing"].map((level) =>
    t.mock.method(logger, level, () => {})
  );

  await runQueue();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(1000);
    await setImmediate();
  }

  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].apiState, "UNKNOWN");
  assert.equal(emitted[0].queueLength, 0);
  assert.deepEqual(logs.flatMap((log) => log.mock.calls), []);

  // An address added while idle is picked up within a second
  memory.db.apiParallelLimit = 0;
  memory.db.collections.empty.addresses = records("late", 1);
  t.mock.timers.tick(999);
  assert.equal(emitted.length, 1);
  t.mock.timers.tick(1);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].queueLength, 1);
});

test("state sent to a browser has the queue length, not its items", async (t) => {
  setup(t, {});
  queue.items = [{ address: "a" }, { address: "b" }];
  const sent = [];

  await requestState({
    socketID: "id",
    io: { to: () => ({ emit: (event, state) => sent.push(state) }) },
  });
  sent.push(await clientState());

  assert.equal(sent.length, 2);
  for (const state of sent) {
    assert.equal(state.queueLength, 2);
    assert.equal("queue" in state, false);
  }
});

test("a new connection is sent the whole Watch List state", async (t) => {
  const collections = { a: { addresses: [] } };
  setup(t, collections, {
    api: "http://node.local:3006",
    mempoolUI: "http://node.local:8080",
    monitor: { interval: 1234 },
  });
  queue.items = [{ address: "a" }, { address: "b" }];
  const server = createServer();
  socketIO.io = null;
  const io = socketIO.init(server);
  const url = await listen(server);

  // Listens before the open event, so the first message cannot be missed
  const ws = new WebSocket(url);
  t.after(async () => {
    ws.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  const { data } = await waitForMessage(ws, (m) => m.event === "updateState");

  assert.deepEqual(data, {
    collections,
    monitor: { interval: 1234 },
    api: "http://node.local:3006",
    mempoolUI: "http://node.local:8080",
    queueLength: 2,
  });
});
