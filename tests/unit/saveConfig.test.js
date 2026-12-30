import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import { WebSocketServer } from "ws";
import saveConfig from "../../server/io/saveConfig.js";
import memory from "../../server/lib/memory.js";
import mempool from "../../server/lib/mempool.js";

const startMempool = async (t) => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  t.after(async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  const tracked = [];
  server.on("connection", (socket) => {
    socket.on("message", (data) => {
      const message = JSON.parse(data);
      if (message.action === "init") {
        socket.send(JSON.stringify({ mempoolInfo: {} }));
      }
      const addresses = message["track-addresses"];
      if (addresses) {
        tracked.push(addresses);
        server.emit("tracked", addresses);
      }
    });
    socket.on("close", () => server.emit("clientClosed"));
  });

  await once(server, "listening");
  return { server, tracked, api: `http://127.0.0.1:${server.address().port}` };
};

const waitFor = (server, event) =>
  once(server, event, { signal: globalThis.AbortSignal.timeout(3000) });

test("saving a new API endpoint moves WebSocket subscriptions to the new server", async (t) => {
  const [original, replacement] = await Promise.all([startMempool(t), startMempool(t)]);
  const io = new EventEmitter();
  const data = { api: original.api, apiDelay: 100, apiParallelLimit: 1 };
  const addresses = [{ address: "existing-address", trackWebsocket: true }];
  memory.db = { ...data, collections: { wallet: { addresses } } };
  const saveDb = t.mock.method(memory, "saveDb", () => true);

  const originalTracking = waitFor(original.server, "tracked");
  await mempool.init(io);
  assert.deepEqual(await originalTracking, [["existing-address"]]);
  const [originalSocket] = original.server.clients;

  assert.deepEqual(await saveConfig({ io, data: { ...data, apiDelay: 200 } }), {
    success: true,
  });
  assert.equal(memory.db.apiDelay, 200);
  assert.equal(originalSocket.readyState, originalSocket.OPEN);
  assert.equal(memory.state.websocketState, "CONNECTED");

  saveDb.mock.mockImplementationOnce(() => false);
  const replacementConfig = { io, data: { ...data, api: replacement.api } };
  assert.deepEqual(await saveConfig(replacementConfig), { error: "Failed to save config" });
  assert.equal(memory.db.api, original.api);
  assert.equal(originalSocket.readyState, originalSocket.OPEN);
  assert.equal(memory.state.websocketState, "CONNECTED");

  const [, replacementTracking, result] = await Promise.all([
    waitFor(original.server, "clientClosed"),
    waitFor(replacement.server, "tracked"),
    saveConfig(replacementConfig),
  ]);
  assert.deepEqual(result, { success: true });
  assert.deepEqual(replacementTracking, [["existing-address"]]);

  const newTracking = waitFor(replacement.server, "tracked");
  addresses.push({ address: "new-address", trackWebsocket: true });
  assert.equal(mempool.updateTrackedAddresses(), true);
  assert.deepEqual(await newTracking, [["existing-address", "new-address"]]);
  assert.deepEqual(original.tracked, [["existing-address"]]);
  assert.equal(original.server.clients.size, 0);
});

test("saveConfig accepts only http and https API endpoints", async (t) => {
  t.mock.method(memory, "saveDb", () => true);
  t.mock.method(mempool, "reconnect", () => {});
  const io = new EventEmitter();
  const save = (api) => saveConfig({ io, data: { api, apiDelay: 100, apiParallelLimit: 1 } });

  for (const api of ["10.21.21.26:3006", "localhost:3006", "mempool.space", "ftp://mempool.space"]) {
    // Rejected whether it is new or already stored from an earlier version
    for (const stored of ["https://mempool.space", api]) {
      memory.db = { api: stored, apiDelay: 5, collections: {} };
      assert.deepEqual(await save(api), {
        error: "API endpoint must start with http:// or https://",
      });
      assert.deepEqual(memory.db, { api: stored, apiDelay: 5, collections: {} });
    }
  }

  for (const api of ["http://10.21.21.26:3006", "https://mempool.space"]) {
    memory.db = { collections: {} };
    assert.deepEqual(await save(api), { success: true });
    assert.equal(memory.db.api, api);
  }
});

const monitorAll = (value) => ({
  chain_in: value,
  chain_out: value,
  mempool_in: value,
  mempool_out: value,
});

const walletDb = () => ({
  collections: {
    wallet: { addresses: [{ address: "a", monitor: monitorAll("alert") }] },
  },
});

const saveWithBroadcasts = async (t, { saveDb = true, data = {} } = {}) => {
  t.mock.method(memory, "saveDb", () => saveDb);
  t.mock.method(mempool, "reconnect", () => {});
  const io = new EventEmitter();
  const emit = t.mock.method(io, "emit", () => true);
  const result = await saveConfig({
    io,
    data: { api: "https://mempool.space", apiDelay: 100, apiParallelLimit: 1, ...data },
  });
  return { result, emitted: emit.mock.calls.map((call) => call.arguments) };
};

test("saving config broadcasts the endpoint and monitor settings to other windows", async (t) => {
  const monitor = monitorAll("auto-accept");
  memory.db = walletDb();

  const { result, emitted } = await saveWithBroadcasts(t, {
    data: { mempoolUI: "https://explorer.example", monitor },
  });

  assert.deepEqual(result, { success: true });
  assert.deepEqual(emitted, [
    [
      "updateState",
      {
        api: "https://mempool.space",
        mempoolUI: "https://explorer.example",
        monitor,
      },
    ],
  ]);
  assert.deepEqual(memory.db.collections, walletDb().collections);
});

test("saving config with updateAllAddresses also broadcasts the updated collections", async (t) => {
  const monitor = monitorAll("auto-accept");
  memory.db = walletDb();

  const { result, emitted } = await saveWithBroadcasts(t, {
    data: { mempoolUI: "https://explorer.example", monitor, updateAllAddresses: true },
  });

  assert.deepEqual(result, { success: true });
  assert.deepEqual(emitted, [
    [
      "updateState",
      {
        api: "https://mempool.space",
        mempoolUI: "https://explorer.example",
        monitor,
        collections: {
          wallet: { addresses: [{ address: "a", monitor }] },
        },
      },
    ],
  ]);
});

test("saving config with a cleared Mempool UI broadcasts an empty string", async (t) => {
  memory.db = { collections: {} };

  const { result, emitted } = await saveWithBroadcasts(t, {
    data: { mempoolUI: "", monitor: monitorAll("alert") },
  });

  assert.deepEqual(result, { success: true });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0][1].mempoolUI, "");
});

test("a failed or rejected config save broadcasts nothing", async (t) => {
  memory.db = { collections: {} };

  const failed = await saveWithBroadcasts(t, {
    saveDb: false,
    data: { mempoolUI: "https://explorer.example", monitor: monitorAll("alert") },
  });
  assert.deepEqual(failed.result, { error: "Failed to save config" });
  assert.deepEqual(failed.emitted, []);

  const rejected = await saveWithBroadcasts(t, { data: { api: "ftp://mempool.space" } });
  assert.deepEqual(rejected.result, {
    error: "API endpoint must start with http:// or https://",
  });
  assert.deepEqual(rejected.emitted, []);
});

const useSettings = (t) => {
  const originalDb = memory.db;
  t.after(() => {
    memory.db = originalDb;
  });
  memory.db = { api: "https://mempool.space", mempoolUI: "" };
  t.mock.method(memory, "saveDb", () => true);
  t.mock.method(mempool, "reconnect", () => {});
  return (data) =>
    saveConfig({
      io: new EventEmitter(),
      data: {
        api: "https://mempool.space",
        apiDelay: 100,
        apiParallelLimit: 1,
        ...data,
      },
    });
};

test("saved URLs are trimmed and lose trailing slashes", async (t) => {
  const save = useSettings(t);
  const result = await save({
    api: "  http://node.local:3006// ",
    mempoolUI: " https://explorer.example/ ",
  });
  assert.deepEqual(result, { success: true });
  assert.equal(memory.db.api, "http://node.local:3006");
  assert.equal(memory.db.mempoolUI, "https://explorer.example");
});

test("a blank or missing Mempool UI is stored empty", async (t) => {
  const save = useSettings(t);
  for (const mempoolUI of ["   ", "", undefined]) {
    assert.deepEqual(await save({ mempoolUI }), { success: true });
    assert.equal(memory.db.mempoolUI, "");
  }
});

test("a Mempool UI that is not an http(s) URL is rejected", async (t) => {
  const save = useSettings(t);
  for (const mempoolUI of ["umbrel.local:3006", "192.168.1.5", "http://"]) {
    assert.deepEqual(await save({ mempoolUI }), {
      error: "Mempool UI must start with http:// or https://",
    });
    assert.equal(memory.db.mempoolUI, "");
  }
});

test("a missing, empty or blank API endpoint is reported as required", async () => {
  const io = new EventEmitter();
  for (const api of [undefined, null, "", "   "]) {
    assert.deepEqual(await saveConfig({ io, data: { api } }), {
      error: "API endpoint is required",
    });
  }
  assert.deepEqual(await saveConfig({ io, data: {} }), {
    error: "API endpoint is required",
  });
  // A non-string value is not a missing field, so it fails the URL check
  assert.match(
    (await saveConfig({ io, data: { api: 42, apiDelay: 100, apiParallelLimit: 1 } })).error,
    /^API endpoint must start with http:\/\/ or https:\/\/$/
  );
});
