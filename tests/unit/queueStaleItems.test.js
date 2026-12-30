import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { test } from "node:test";
import deleteItem from "../../server/io/delete.js";
import editCollection from "../../server/io/editCollection.js";
import importCollections from "../../server/io/importCollections.js";
import socketIO from "../../server/io/index.js";
import memory from "../../server/lib/memory.js";
import enqueue from "../../server/lib/queue/enqueue.js";
import queue from "../../server/lib/queue/index.js";
import runQueue from "../../server/lib/queue/run.js";

const makeAddress = (address) => ({
  address,
  name: address,
  expect: { chain_in: 42, chain_out: 0, mempool_in: 0, mempool_out: 0 },
  actual: null,
});

const setup = async (t) => {
  const originalDb = memory.db;
  const originalApiState = memory.state.apiState;
  const originalIo = socketIO.io;
  const originalQueue = { ...queue };
  const statuses = [];
  const paths = [];
  const server = http.createServer();
  server.on("request", ({ url }) => paths.push(url));
  const respond = (response) => response.end(JSON.stringify({
    chain_stats: { funded_txo_sum: 42 },
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
    memory.db = originalDb;
    memory.state.apiState = originalApiState;
    socketIO.io = originalIo;
    Object.assign(queue, originalQueue);
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(memory, "saveDb", () => true);

  const record = makeAddress("address");
  const io = {
    emit: (_event, { apiState }) => {
      if (apiState) statuses.push(apiState);
    },
  };
  memory.db = {
    ...originalDb,
    collections: { Main: { addresses: [record] } },
    api: `http://127.0.0.1:${server.address().port}`,
    apiDelay: 5000,
    apiParallelLimit: 1,
  };
  memory.state.apiState = "GOOD";
  socketIO.io = io;
  queue.items = [];
  queue.lastProcessedTime = 0;
  enqueue({ collectionName: "Main" });

  return { io, paths, record, respond, server, statuses };
};

test("renaming a collection keeps waiting and in-flight checks attached", async (t) => {
  const { io, paths, record, respond, server, statuses } = await setup(t);
  const rename = async (oldName, newName) => {
    assert.deepEqual(await editCollection({ data: { oldName, newName }, io }), {
      success: true,
    });
  };

  await rename("Main", "Savings");
  assert.equal(queue.items[0].collectionName, "Savings");
  assert.equal(record.queued, true);

  // Pause the shifted check before it can call the API.
  queue.lastProcessedTime = Date.now();
  const request = once(server, "request", { signal: AbortSignal.timeout(5000) });
  const pass = runQueue();
  assert.deepEqual(queue.items, []);
  await rename("Savings", "Budget");
  t.mock.timers.tick(memory.db.apiDelay);
  const [, response] = await request;
  await rename("Budget", "Reserve");
  respond(response);
  await pass;

  assert.deepEqual(paths, ["/api/address/address"]);
  assert.equal(memory.db.collections.Reserve.addresses[0], record);
  assert.equal(record.queued, false);
  assert.equal(record.actual.chain_in, 42);
  assert.ok(statuses.length > 0);
  assert.ok(statuses.every((status) => status === "GOOD"));
  assert.equal(memory.state.apiState, "GOOD");
});

test("a stale waiting item cannot issue an API request", async (t) => {
  const { paths, respond, server } = await setup(t);
  server.on("request", (_request, response) => respond(response));
  queue.items.unshift({ address: "missing", collectionName: "Main" });
  await runQueue();
  assert.deepEqual(paths, []);
  assert.equal(queue.items.length, 1);
});

test("deleting an address during a successful request leaves the API healthy", async (t) => {
  const { io, record, respond, server, statuses } = await setup(t);
  const request = once(server, "request", { signal: AbortSignal.timeout(5000) });
  const pass = runQueue();
  const [, response] = await request;
  assert.deepEqual(await deleteItem({
    data: { collectionName: "Main", address: record.address },
    io,
  }), { success: true });

  respond(response);
  await pass;

  assert.equal(record.actual, null);
  assert.equal(memory.state.apiState, "GOOD");
  assert.ok(statuses.every((status) => status === "GOOD"));
});

test("import empties the waiting queue and protects replacement rows from older responses", async (t) => {
  const { io, paths, record, respond, server, statuses } = await setup(t);
  memory.db.collections.Main.addresses.push(makeAddress("pending"));
  enqueue({ collectionName: "Main" });
  assert.equal(queue.items.length, 2);

  const request = once(server, "request", { signal: AbortSignal.timeout(5000) });
  const pass = runQueue();
  const [, response] = await request;
  const replacement = makeAddress(record.address);
  const collections = { Main: { addresses: [replacement] } };
  assert.deepEqual(await importCollections({ data: { collections }, io }), {
    success: true,
  });
  assert.deepEqual(queue.items, []);
  const [installed] = memory.db.collections.Main.addresses;
  enqueue({ collectionName: "Main" });

  respond(response);
  await pass;

  assert.deepEqual(paths, ["/api/address/address"]);
  assert.equal(record.actual, null);
  assert.equal(installed.queued, true);
  assert.equal(installed.actual, null);
  assert.equal(queue.items.length, 1);
  assert.equal(memory.state.apiState, "GOOD");
  assert.ok(statuses.every((status) => status === "GOOD"));
});
