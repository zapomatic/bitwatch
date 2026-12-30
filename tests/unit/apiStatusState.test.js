import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import memory from "../../server/lib/memory.js";
import socketIO from "../../server/io/index.js";
import clientState from "../../server/io/client.js";
import runQueue from "../../server/lib/queue/run.js";
import queue from "../../server/lib/queue/index.js";

const withState = (t, apiState) => {
  const originalDb = memory.db;
  const originalState = { ...memory.state };
  memory.db = {
    ...originalDb,
    collections: {
      Keys: { addresses: [{ address: "xpub-derived", actual: null }] },
    },
  };
  memory.state.apiState = apiState;
  t.after(() => {
    memory.db = originalDb;
    Object.assign(memory.state, originalState);
  });
};

test("a browser connecting gets the server's apiState and does not change it", async (t) => {
  withState(t, "ERROR");
  const payload = await clientState();
  assert.equal(payload.apiState, "ERROR");
  assert.equal(memory.state.apiState, "ERROR");
});

test("queue state updates include apiState, and clear a stale error once no addresses are left", async (t) => {
  withState(t, "ERROR");
  memory.db.collections = {};
  memory.db.apiDelay = 5000;
  const emitted = [];
  const originalIo = socketIO.io;
  socketIO.io = { emit: (event, payload) => emitted.push({ event, payload }) };
  t.after(() => {
    socketIO.io = originalIo;
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await runQueue();
  const update = emitted.find((e) => e.event === "updateState");
  assert.ok(update, "runQueue emits updateState");
  assert.equal(update.payload.apiState, "UNKNOWN");
  assert.equal(memory.state.apiState, "UNKNOWN");
});

test("an error is kept while only an extended key has addresses to poll", async (t) => {
  withState(t, "ERROR");
  memory.db.collections = {
    Keys: {
      addresses: [],
      extendedKeys: [{ name: "Key", addresses: [{ address: "derived" }] }],
    },
  };
  memory.db.apiDelay = 5000;
  memory.db.apiParallelLimit = 0; // queue the address without fetching it
  const originalIo = socketIO.io;
  socketIO.io = { emit: () => {} };
  t.after(() => {
    socketIO.io = originalIo;
    queue.items = [];
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await runQueue();
  assert.equal(memory.state.apiState, "ERROR");
});
