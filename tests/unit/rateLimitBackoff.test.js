import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { after, afterEach, beforeEach, mock, test } from "node:test";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-backoff-"));
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
process.env.DATA_DIR = dataDir;
// run.js reads NODE_ENV when it loads: test mode skips enqueueing from the DB.
process.env.NODE_ENV = "test";

const { default: memory } = await import("../../server/lib/memory.js");
const { default: socketIO } = await import("../../server/io/index.js");
const { default: queue } = await import("../../server/lib/queue/index.js");
const { default: runQueue } = await import("../../server/lib/queue/run.js");

const address = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

// What the API answers: "429", "500" or "ok".
let mode = "ok";
// memory.state.apiState as seen by the API at each request.
let statesAtRequest = [];
let server;
let emitted = [];

const reply = (req, res) => {
  statesAtRequest.push(memory.state.apiState);
  if (mode === "429") {
    res.writeHead(429);
    res.end("Too Many Requests");
  } else if (mode === "500") {
    res.writeHead(500);
    res.end("boom");
  } else {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ chain_stats: { funded_txo_sum: 5, spent_txo_sum: 2 } }));
  }
};

// Runs one queue pass. The retry waits use setTimeout, so the mocked clock is
// advanced until the pass finishes.
const runOnce = async () => {
  queue.items = [{ address }];
  queue.lastProcessedTime = 0;
  let done = false;
  const pass = runQueue().finally(() => {
    done = true;
  });
  while (!done) {
    mock.timers.tick(1000);
    await setImmediate();
  }
  await pass;
};

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  statesAtRequest = [];
  emitted = [];
  mode = "ok";
  socketIO.io = { emit: (event, state) => emitted.push(state?.apiState) };
  server = http.createServer(reply);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  memory.db = {
    ...memory.db,
    api: `http://127.0.0.1:${server.address().port}`,
    apiDelay: 1000,
    apiParallelLimit: 1,
    collections: {
      main: {
        addresses: [{ address, name: "Vault", expect: {}, actual: null }],
      },
    },
  };
  memory.state.apiState = "UNKNOWN";
});

afterEach(async () => {
  mock.timers.reset();
  await new Promise((r) => server.close(r));
});

test("429 responses set BACKOFF during the retries and after they run out", async () => {
  mode = "429";
  await runOnce();

  // The API was asked 5 times. Every request after the first came while
  // the retries were waiting, so BACKOFF must already be set for them.
  assert.equal(statesAtRequest.length, 5);
  assert.deepEqual(statesAtRequest.slice(1), ["BACKOFF", "BACKOFF", "BACKOFF", "BACKOFF"]);
  assert.ok(emitted.includes("BACKOFF"), "BACKOFF is emitted to clients during retries");
  // Retries have run out and the failure is still a rate limit.
  assert.equal(memory.state.apiState, "BACKOFF");
});

test("the next successful check sets GOOD again after BACKOFF", async () => {
  mode = "429";
  await runOnce();
  assert.equal(memory.state.apiState, "BACKOFF");

  mode = "ok";
  await runOnce();
  assert.equal(memory.state.apiState, "GOOD");
});

test("other API errors still set ERROR", async () => {
  mode = "500";
  await runOnce();
  assert.equal(statesAtRequest.length, 1, "non-429 errors are not retried");
  assert.equal(memory.state.apiState, "ERROR");
});
