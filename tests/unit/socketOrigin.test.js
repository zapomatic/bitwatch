import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";

const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-origin-"));
process.env.DATA_DIR = dataDir;
const { default: socketIO } = await import("../../server/io/index.js");

const server = http.createServer();
let port;

before(async () => {
  socketIO.init(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
});

after(async () => {
  await socketIO.io.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// Resolves true when the handshake is accepted, false when it is refused
// (Engine.IO answers a refused upgrade with 400, a refused poll with 403)
const connects = (headers) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`, {
      headers,
    });
    ws.on("open", () => {
      ws.close();
      resolve(true);
    });
    ws.on("unexpected-response", (req, res) => {
      req.destroy();
      if (res.statusCode === 400) resolve(false);
      else reject(new Error(`unexpected status ${res.statusCode}`));
    });
    ws.on("error", reject);
  });

const host = "umbrel.local:3117";

test("accepts the app's own page, on any port", async () => {
  for (const headers of [
    { host, origin: "http://umbrel.local:3117" },
    { host: "localhost:3117", origin: "http://localhost:3118" },
    { host: "localhost:3119", origin: "http://localhost:3120" },
    { host: "[::1]:3117", origin: "http://[::1]:3117" },
    { host: "Umbrel.local:3117", origin: "https://umbrel.local" },
    { host }, // no Origin: not a browser page
  ]) {
    assert.equal(await connects(headers), true, JSON.stringify(headers));
  }
});

test("refuses other websites", async () => {
  for (const origin of [
    "https://example.com",
    "http://umbrel.local.example.com:3117",
    "http://umbrel.local@example.com",
    "null",
    "",
  ]) {
    assert.equal(await connects({ host, origin }), false, origin);
  }
});

test("does not let X-Forwarded-Host vouch for an origin", async () => {
  const headers = {
    host,
    origin: "https://example.com",
    "x-forwarded-host": "example.com",
  };
  assert.equal(await connects(headers), false);
});

test("refuses other websites over long polling too", async () => {
  const response = await globalThis.fetch(
    `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`,
    { headers: { origin: "https://example.com" } }
  );
  assert.equal(response.status, 403);
});
