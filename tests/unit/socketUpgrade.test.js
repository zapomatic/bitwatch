import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";

// Both attacks end the process that serves them, so the server runs in a child.
const serverScript = `
  import http from "node:http";
  import socketIO from "./server/io/index.js";
  const server = http.createServer();
  socketIO.init(server);
  server.listen(0, "127.0.0.1", () => process.send(server.address().port));
`;

const startServer = async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-upgrade-"));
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

const assertStillServing = async ({ child, port }) => {
  await delay(500);
  assert.equal(child.exitCode, null, "server process exited");
  const response = await globalThis.fetch(
    `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`
  );
  assert.equal(response.status, 200);
};

test("resetting an unhandled WebSocket upgrade leaves the server running", async (t) => {
  const server = await startServer(t);
  const socket = net.connect(server.port, "127.0.0.1");
  await once(socket, "connect");
  socket.write(
    "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"
  );
  await delay(100);
  socket.resetAndDestroy();

  await assertStillServing(server);
});

test("upgrading with a mismatched protocol version leaves the server running", async (t) => {
  const server = await startServer(t);
  const base = `127.0.0.1:${server.port}/socket.io/`;
  const handshake = await globalThis.fetch(`http://${base}?EIO=4&transport=polling`);
  const { sid } = JSON.parse((await handshake.text()).slice(1));

  const ws = new WebSocket(`ws://${base}?EIO=3&transport=websocket&sid=${sid}`);
  ws.on("error", () => {}); // a fixed server may refuse the upgrade
  t.after(() => ws.terminate());
  ws.on("open", () => ws.send("2probe"));
  ws.on("message", () => {
    ws.send("5");
    ws.send("2");
  });

  await assertStillServing(server);
});
