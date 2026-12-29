import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A handler that throws must not end the server process, so the server runs in a child.
// DATA_DIR points at a temp directory, so no real db.json is read or written.
const serverScript = `
  import http from "node:http";
  import socketIO from "./server/io/index.js";
  const server = http.createServer();
  socketIO.init(server);
  server.listen(0, "127.0.0.1", () => process.send(server.address().port));
`;

const startServer = async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-io-errors-"));
  const child = spawn(process.execPath, ["--input-type=module", "-e", serverScript], {
    env: { ...process.env, DATA_DIR: dataDir, NODE_ENV: "test" },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  t.after(() => {
    child.kill();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const [port] = await once(child, "message", {
    signal: globalThis.AbortSignal.timeout(10000),
  });
  return { child, port };
};

// Socket.IO v4 over WebSocket: "42<id>[event, data]" sends with an ack id, and the
// server answers with "43<id>[response]".
const waitForPacket = (ws, prefix, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const onMessage = (raw) => {
      const packet = raw.toString();
      if (!packet.startsWith(prefix)) return;
      clearTimeout(timer);
      ws.off("message", onMessage);
      resolve(packet.slice(prefix.length));
    };
    const timer = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error(`no packet starting with "${prefix}" within ${timeoutMs}ms`));
    }, timeoutMs);
    ws.on("message", onMessage);
  });

const emitWithAck = async (ws, id, event, data) => {
  const reply = waitForPacket(ws, `43${id}`);
  ws.send(`42${id}${JSON.stringify([event, data])}`);
  return JSON.parse(await reply)[0];
};

const connect = async (t, port) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
  t.after(() => ws.terminate());
  await once(ws, "open");
  await waitForPacket(ws, "0");
  ws.send("40");
  await waitForPacket(ws, "40");
  return ws;
};

test("a malformed extended key returns an error and the server keeps serving", async (t) => {
  const server = await startServer(t);
  const ws = await connect(t, server.port);

  const rejected = await emitWithAck(ws, 1, "addExtendedKey", {
    collectionName: "Test",
    name: "Mistyped",
    key: "xpubGARBAGE",
    derivationPath: "m/0",
    gapLimit: 20,
    initialAddresses: 5,
    skip: 0,
    monitor: {},
  });
  assert.equal(typeof rejected.error, "string", "client should receive an error");
  assert.ok(rejected.error.length > 0);

  await delay(200);
  assert.equal(server.child.exitCode, null, "server process exited");

  const config = await emitWithAck(ws, 2, "getConfig", {});
  assert.equal(config.error, undefined);
  assert.ok("apiDelay" in config);
});
