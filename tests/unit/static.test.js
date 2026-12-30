import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs, {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import fsPromises from "node:fs/promises";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { WebSocket } from "ws";
import serveStatic from "../../server/lib/static.js";
import { connect, emitWithAck } from "./helpers/websocket.js";

const INDEX = "<!doctype html>index";
// Far larger than the socket buffers, so a download can be left unfinished
const BIG = "x".repeat(32 * 1024 * 1024);
// Random, so that it stays large when compressed
const NOISE = randomBytes(16 * 1024 * 1024).toString("base64");
const BUNDLE = "console.log(1);\n".repeat(200);
const HASHED = [
  "static/index.ABCD2345.js",
  "static/index.ABCD2345.js.map",
  "static/index.ZYXW7654.css",
  "static/roboto-latin-400-normal.QRST2345.woff2",
];

const temp = mkdtempSync(path.join(tmpdir(), "bitwatch-static-"));
const root = path.join(temp, "build");
let server;
let port;

before(async () => {
  mkdirSync(path.join(root, "static", "js"), { recursive: true });
  const write = (name, body) => writeFileSync(path.join(temp, name), body);
  write("secret.txt", "SECRET");
  write("build/index.html", INDEX);
  write("build/static/js/main.js", "console.log(1)");
  write("build/favicon.ico", "icon");
  write("build/big.bin", BIG);
  write("build/noise.txt", NOISE);
  for (const name of HASHED) write(`build/${name}`, BUNDLE);
  write("build/static/index.licenses.txt", BUNDLE);
  write("build/bundle.png", BUNDLE);
  write("build/.env", "SECRET");
  write("build/locked.txt", "locked");
  chmodSync(path.join(root, "locked.txt"), 0o000);
  symlinkSync(path.join(temp, "secret.txt"), path.join(root, "link.txt"));
  symlinkSync(temp, path.join(root, "linkdir"));

  server = http.createServer(serveStatic(root));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  ({ port } = server.address());
});

after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(temp, { recursive: true, force: true });
});

// http.request sends the path as written; fetch would resolve "../" itself
const get = (url, { method = "GET", headers, to = port } = {}) =>
  new Promise((resolve, reject) => {
    http
      .request({ host: "127.0.0.1", port: to, path: url, method, headers })
      .on("response", (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () => {
          const raw = Buffer.concat(chunks);
          resolve({ status: res.statusCode, headers: res.headers, raw, body: raw.toString() });
        });
      })
      .on("error", reject)
      .end();
  });

test("serves files with their content type and cache headers", async () => {
  const js = await get("/static/js/main.js?v=2");
  assert.equal(js.status, 200);
  assert.equal(js.body, "console.log(1)");
  assert.equal(js.headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal(js.headers["content-length"], "14");
  assert.equal(js.headers["cache-control"], "public, max-age=0");
  assert.match(js.headers.etag, /^W\/"e-[0-9a-f]+"$/);
  assert.ok(js.headers["last-modified"]);
  assert.equal((await get("/favicon.ico")).headers["content-type"], "image/x-icon");
});

test("explains how to allow a public domain instead of serving the page", async () => {
  const refused = await get("/", { headers: { Host: "bitwatch.example.com" } });
  assert.equal(refused.status, 403);
  assert.equal(refused.headers["content-type"], "text/plain; charset=utf-8");
  assert.match(refused.body, /ALLOWED_HOSTS=bitwatch\.example\.com/);

  for (const Host of ["umbrel.local:3117", "nas", "[::1]:3117"]) {
    assert.equal((await get("/", { headers: { Host } })).status, 200, Host);
  }
});

test("answers HEAD with the headers and no body", async () => {
  const head = await get("/static/js/main.js", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers["content-length"], "14");
  assert.equal(head.body, "");
});

test("answers 304 when the browser already has the file", async () => {
  const { etag } = (await get("/")).headers;
  for (const value of [etag, `"other", ${etag.slice(2)}`, "*"]) {
    const cached = await get("/", { headers: { "If-None-Match": value } });
    assert.equal(cached.status, 304, value);
    assert.equal(cached.body, "");
  }
  const stale = await get("/", { headers: { "If-None-Match": 'W/"0-0"' } });
  assert.equal(stale.status, 200);
});

const accept = (value, extra) => ({ headers: { "Accept-Encoding": value, ...extra } });
const DECODE = { br: brotliDecompressSync, gzip: gunzipSync };

test("compresses text files with the encoding the browser accepts", async () => {
  for (const [header, encoding] of [
    ["gzip, deflate, br, zstd", "br"],
    ["gzip", "gzip"],
    ["GZip;Q=0.5, BR", "br"],
    ["br;q=0, gzip", "gzip"],
    ["br ; q=0.0 , gzip;q=0.1", "gzip"],
    ["*", "br"],
    ["br;q=0, *", "gzip"],
  ]) {
    const res = await get("/static/index.ABCD2345.js", accept(header));
    assert.equal(res.headers["content-encoding"], encoding, header);
    assert.equal(res.headers["content-length"], undefined, header);
    assert.equal(res.headers.vary, "Accept-Encoding", header);
    assert.ok(res.raw.length < BUNDLE.length / 2, header);
    assert.equal(DECODE[encoding](res.raw).toString(), BUNDLE, header);
  }
  const map = await get("/static/index.ABCD2345.js.map", accept("br"));
  assert.equal(map.headers["content-encoding"], "br");
});

test("sends text files as they are when no encoding is accepted", async () => {
  for (const header of ["", "identity", "deflate", "gzip;q=0, br;q=0", "*;q=0"]) {
    const res = await get("/static/index.ABCD2345.js", accept(header));
    assert.equal(res.headers["content-encoding"], undefined, header);
    assert.equal(res.headers["content-length"], String(BUNDLE.length), header);
    assert.equal(res.headers.vary, "Accept-Encoding", header);
    assert.equal(res.body, BUNDLE, header);
  }
  const none = await get("/static/index.ABCD2345.js");
  assert.equal(none.headers["content-encoding"], undefined);
  assert.equal(none.headers.vary, "Accept-Encoding");
});

test("leaves small files and images uncompressed", async () => {
  for (const url of ["/static/js/main.js", "/bundle.png"]) {
    const res = await get(url, accept("br, gzip"));
    assert.equal(res.headers["content-encoding"], undefined, url);
    assert.equal(res.headers.vary, undefined, url);
  }
});

test("gives each encoding its own ETag", async () => {
  const url = "/static/index.ABCD2345.js";
  const etags = {};
  for (const encoding of ["identity", "gzip", "br"]) {
    etags[encoding] = (await get(url, accept(encoding))).headers.etag;
  }
  assert.equal(new Set(Object.values(etags)).size, 3);
  for (const [encoding, etag] of Object.entries(etags)) {
    for (const [other, value] of Object.entries(etags)) {
      const res = await get(url, accept(encoding, { "If-None-Match": value }));
      assert.equal(res.status, other === encoding ? 304 : 200, `${other} for ${encoding}`);
      assert.equal(res.headers.etag, etag);
      assert.equal(res.headers.vary, "Accept-Encoding");
    }
  }
});

test("answers HEAD for a compressed file without reading it", async (t) => {
  const url = "/static/index.ABCD2345.js";
  const full = await get(url, accept("br"));
  const open = t.mock.method(fs, "createReadStream");
  syncBuiltinESMExports();
  t.after(() => {
    open.mock.restore();
    syncBuiltinESMExports();
  });
  const head = await get(url, { method: "HEAD", ...accept("br") });
  for (const name of ["content-encoding", "content-type", "etag", "vary", "cache-control"]) {
    assert.equal(head.headers[name], full.headers[name], name);
  }
  assert.equal(head.headers["content-length"], undefined);
  assert.equal(head.body, "");
  assert.equal(open.mock.callCount(), 0);
});

test("lets the browser keep hashed build files for good", async () => {
  const immutable = "public, max-age=31536000, immutable";
  for (const name of HASHED) {
    const res = await get(`/${name}`);
    assert.equal(res.headers["cache-control"], immutable, name);
    const cached = await get(`/${name}`, { headers: { "If-None-Match": res.headers.etag } });
    assert.equal(cached.headers["cache-control"], immutable, name);
  }
  for (const url of ["/", "/index.html", "/static/index.licenses.txt"]) {
    assert.equal((await get(url)).headers["cache-control"], "public, max-age=0", url);
  }
});

test("does not let the browser keep the page served for a missing hashed file", async () => {
  for (const url of ["/static/index.OLDHASH2.js", "/static/index.OLDHASH2.css"]) {
    const res = await get(url);
    assert.equal(res.body, INDEX, url);
    assert.equal(res.headers["cache-control"], "public, max-age=0", url);
  }
});

test("resolves the folder once, after it exists", async (t) => {
  const later = path.join(temp, "later");
  const other = http.createServer(serveStatic(later));
  other.listen(0, "127.0.0.1");
  await once(other, "listening");
  const resolve = t.mock.method(fsPromises, "realpath");
  syncBuiltinESMExports();
  t.after(() => {
    resolve.mock.restore();
    syncBuiltinESMExports();
    other.closeAllConnections();
    other.close();
  });
  const to = other.address().port;

  assert.equal((await get("/", { to })).status, 404);
  mkdirSync(later);
  writeFileSync(path.join(later, "index.html"), INDEX);
  assert.equal((await get("/", { to })).status, 200);

  resolve.mock.resetCalls();
  assert.equal((await get("/config", { to })).status, 200);
  assert.ok(resolve.mock.calls.every((call) => call.arguments[0] !== later));
});

test("the page, its files and the refusal cannot be framed by other sites", async () => {
  const { etag } = (await get("/")).headers;
  const responses = [
    await get("/"),
    await get("/static/js/main.js"),
    await get("/", { headers: { "If-None-Match": etag } }),
    await get("/", { headers: { Host: "bitwatch.example.com" } }),
  ];
  assert.deepEqual(responses.map((res) => res.status), [200, 200, 304, 403]);
  for (const res of responses) {
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["content-security-policy"], "frame-ancestors 'none'");
  }
});

test("serves index.html for client routes and unknown paths", async () => {
  for (const url of ["/", "/config", "/integrations", "/static", "/index.html/"]) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.equal(res.body, INDEX, url);
    assert.equal(res.headers["content-type"], "text/html; charset=utf-8", url);
  }
});

test("never serves hidden files or anything outside the folder", async () => {
  for (const url of [
    "/.env",
    "/%2eenv",
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/%2e%2e%2fsecret.txt",
    "/static/..%2f..%2fsecret.txt",
    "/..%5csecret.txt",
    `/${encodeURIComponent(path.join(temp, "secret.txt"))}`,
    "//../secret.txt",
    "http://127.0.0.1/../secret.txt",
    "/link.txt",
    "/linkdir/secret.txt",
    `/${"a".repeat(5000)}`,
  ]) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.equal(res.body, INDEX, url);
  }
});

test("rejects malformed URLs and other methods", async () => {
  for (const url of ["/%", "/%ff", "/%00", "/index.html%00.js"]) {
    assert.equal((await get(url)).status, 400, url);
  }
  const post = await get("/", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, "GET, HEAD");
});

test("drops the connection when a file cannot be read", {
  // root reads files whatever their mode
  skip: process.getuid?.() === 0,
}, async () => {
  await assert.rejects(get("/locked.txt"));
  assert.equal((await get("/")).status, 200);
});

test("closes the file when the browser leaves mid-download", {
  skip: process.platform === "win32",
}, async () => {
  const openFiles = () => readdirSync("/dev/fd").length;
  const before = openFiles();
  for (let i = 0; i < 20; i++) {
    for (const [url, encoding] of [["/big.bin"], ["/noise.txt", "br"], ["/noise.txt", "gzip"]]) {
      const headers = encoding ? { "Accept-Encoding": encoding } : {};
      const req = http.get({ host: "127.0.0.1", port, path: url, headers });
      await once(req, "response");
      req.destroy();
    }
  }
  await delay(500);
  assert.ok(openFiles() < before + 10, `${before} -> ${openFiles()} open files`);
});

test("the server serves the page next to an origin-checked socket", { timeout: 30000 }, async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-static-data-"));
  // PORT 0 picks a free port, which the child reports once it is listening
  const script = `
    import http from "node:http";
    const listen = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      this.once("listening", () => setImmediate(() => process.send(this.address().port)));
      return listen.apply(this, args);
    };
    await import("./server/index.js");
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: "0",
      DATA_DIR: dataDir,
      MEMPOOL_API: "http://127.0.0.1:9",
    },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  t.after(() => {
    child.kill("SIGKILL");
    rmSync(dataDir, { recursive: true, force: true });
  });
  const [to] = await once(child, "message");

  // 404 from our handler when the client has not been built
  const page = await get("/config", { to });
  assert.ok([200, 404].includes(page.status));
  assert.equal(page.headers["x-powered-by"], undefined);

  const url = `ws://127.0.0.1:${to}/ws`;
  const own = await connect(t, url, { origin: `http://127.0.0.1:${to}` });
  assert.ok("apiDelay" in await emitWithAck(own, 0, "getConfig"));

  const other = new WebSocket(url, { origin: "http://evil.example" });
  t.after(() => other.terminate());
  const [error] = await once(other, "error", { signal: globalThis.AbortSignal.timeout(5000) });
  assert.match(error.message, /Unexpected server response: 401/);

  const legacy = await get("/socket.io/?EIO=4&transport=polling", { to });
  assert.equal(legacy.status, page.status);
  assert.equal(legacy.body, page.body);
});
