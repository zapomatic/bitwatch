import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { listen } from "./helpers/websocket.js";

const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-origin-"));
process.env.DATA_DIR = dataDir;
process.env.ALLOWED_HOSTS = "Bitwatch.example.com, https://watch.example.org:8443/";
const { default: socketIO } = await import("../../server/io/index.js");

const server = http.createServer();
let url;

before(async () => {
  socketIO.init(server);
  url = await listen(server);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dataDir, { recursive: true, force: true });
});

const connects = (headers) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers,
      handshakeTimeout: 5000,
    });
    ws.on("open", () => ws.close());
    ws.on("close", () => resolve(true));
    ws.on("unexpected-response", (req, res) => {
      if (res.statusCode === 401) resolve(false);
      else reject(new Error(`unexpected status ${res.statusCode}`));
      req.destroy();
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

test("accepts names an outside website cannot control", async () => {
  for (const host of [
    "192.168.1.5:3117",
    "[fd00::5]:3117",
    "nas:3117",
    "umbrel.local.",
    "bitwatch.lan",
    "bitwatch.internal",
    "bitwatch.home.arpa",
    "nas.tail1234.ts.net",
    `${"a".repeat(56)}.onion`,
  ]) {
    assert.equal(await connects({ host, origin: `http://${host}` }), true, host);
  }
});

test("refuses a public domain pointed at this server unless it is listed", async () => {
  for (const [host, expected] of [
    ["rebound.example.net:3117", false],
    ["rebound.example.net.", false],
    ["192.168.1.5.nip.io", false],
    ["umbrel.local.example.net", false],
    ["evil-ts.net", false],
    ["fritz.box", false],
    ["other.example.com", false],
    ["sub.bitwatch.example.com", false],
    ["bitwatch.example.com", true],
    ["BITWATCH.example.com:8443", true],
    ["watch.example.org", true],
  ]) {
    const origin = `https://${host}`;
    assert.equal(await connects({ host, origin }), expected, host);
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
