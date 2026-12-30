import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { connect, emitWithAck, listen, waitForMessage } from "./helpers/websocket.js";

const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-io-"));
process.env.DATA_DIR = dataDir;
const { default: socketIO } = await import("../../server/io/index.js");
const server = createServer();
let url;

before(async () => {
  socketIO.init(server);
  url = await listen(server);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dataDir, { recursive: true, force: true });
});

test("a malformed extended key returns an ack with an error and the server keeps serving", async (t) => {
  const ws = await connect(t, url);
  const rejected = await emitWithAck(ws, 0, "addExtendedKey", {
    collectionName: "Test",
    name: "Mistyped",
    key: "xpubGARBAGE",
    derivationPath: "m/0",
    gapLimit: 20,
    initialAddresses: 5,
    skip: 0,
    monitor: {},
  });
  assert.equal(typeof rejected.error, "string");
  assert.ok(rejected.error.length > 0);
  const config = await emitWithAck(ws, 1, "getConfig");
  assert.equal(config.error, undefined);
  assert.ok("apiDelay" in config);
});

test("requestState replies only to the requesting client", async (t) => {
  const first = await connect(t, url);
  const second = await connect(t, url);
  // Takes the state sent on connect first, so later updates are request replies
  await emitWithAck(second, 0, "getConfig");
  const isRequestedState = ({ event, data }) => event === "updateState" && "api" in data;
  const extraUpdates = [];
  second.on("message", (raw) => {
    const message = JSON.parse(raw);
    if (isRequestedState(message)) extraUpdates.push(message);
  });
  await emitWithAck(first, 1, "getConfig");
  const update = waitForMessage(first, isRequestedState);
  assert.deepEqual(await emitWithAck(first, 0, "requestState"), { success: true });
  assert.ok((await update).data.collections);
  await emitWithAck(second, 1, "getConfig");
  assert.deepEqual(extraUpdates, []);
});

test("imports a multi-megabyte JSON backup, saves it, and broadcasts it to both clients", async (t) => {
  const first = await connect(t, url);
  const second = await connect(t, url);
  const addresses = Array.from({ length: 10000 }, (_, index) => ({
    address: "bc1q-synthetic-fixture",
    name: `Address ${index} ${"x".repeat(250)}`,
    expect: { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 },
  }));
  const backup = { collections: { Imported: { addresses } } };
  assert.ok(Buffer.byteLength(JSON.stringify(backup)) > 3 * 1024 * 1024);
  const isImport = ({ event, data }) => event === "updateState" && data.collections?.Imported;
  const broadcasts = Promise.all([
    waitForMessage(first, isImport),
    waitForMessage(second, isImport),
  ]);
  assert.deepEqual(await emitWithAck(first, 0, "importCollections", backup), { success: true });
  for (const update of await broadcasts) {
    // Imported addresses arrive unchecked, with the default monitoring filled in
    const imported = update.data.collections.Imported.addresses;
    assert.equal(imported.length, addresses.length);
    const { actual, error, errorMessage, monitor, ...first } = imported[0];
    assert.deepEqual(first, addresses[0]);
    assert.deepEqual({ actual, error, errorMessage }, { actual: null, error: false, errorMessage: null });
    assert.ok(monitor);
  }
  const saved = JSON.parse(readFileSync(path.join(dataDir, "db.json"), "utf8"));
  const savedAddresses = saved.collections.Imported.addresses;
  assert.equal(savedAddresses.length, addresses.length);
  assert.equal(savedAddresses.at(-1).name, addresses.at(-1).name);
});

test("invalid JSON closes that socket and another client can still get an ack", async (t) => {
  const ws = await connect(t, url);
  const closed = once(ws, "close", { signal: globalThis.AbortSignal.timeout(5000) });
  ws.send("{");
  assert.equal((await closed)[0], 1007);
  const next = await connect(t, url);
  assert.ok("apiDelay" in await emitWithAck(next, 0, "getConfig"));
});
