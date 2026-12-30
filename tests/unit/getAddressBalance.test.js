import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import memory from "../../server/lib/memory.js";
import getAddressBalance from "../../server/lib/getAddressBalance.js";
import socketIO from "../../server/io/index.js";
import editAddress from "../../server/io/editAddress.js";
import editCollection from "../../server/io/editCollection.js";
import enqueue from "../../server/lib/queue/enqueue.js";
import runQueue from "../../server/lib/queue/run.js";
import telegram from "../../server/lib/telegram.js";

const withServer = async (handler, fn) => {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  memory.db = { ...(memory.db || {}), api: `http://127.0.0.1:${server.address().port}` };
  try {
    await fn();
  } finally {
    await new Promise((r) => server.close(r));
  }
};

test("HTML 200 reply returns an error instead of crashing", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><html></html>");
    },
    async () => {
      const r = await getAddressBalance("addr");
      assert.equal(r.error, true);
    }
  );
});

test("JSON reply without chain_stats is an error, not zero balance", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ foo: "bar" }));
    },
    async () => {
      const r = await getAddressBalance("addr");
      assert.equal(r.error, true);
      assert.equal(r.actual, undefined);
    }
  );
});

test("valid reply returns balances", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200);
      res.end(JSON.stringify({ chain_stats: { funded_txo_sum: 5, spent_txo_sum: 2 } }));
    },
    async () => {
      const r = await getAddressBalance("addr");
      assert.equal(r.actual.chain_in, 5);
      assert.equal(r.actual.chain_out, 2);
    }
  );
});

test("collection checks, Telegram alerts and edits keep watch details out of default logs", async (t) => {
  const address = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
  const mainChatId = "-1001234567890";
  const overrideChatId = "-1009876543210";
  const chainIn = 123456789;
  const chainOut = 98765432;
  const monitor = { chain_in: "alert", chain_out: "auto-accept" };
  const lines = [];
  t.mock.method(console, "log", (line) => lines.push(line));
  t.mock.method(memory, "saveDb", () => true);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const originalIo = socketIO.io;
  const originalDb = memory.db;
  const originalEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  socketIO.io = { emit: () => {} };
  t.after(async () => {
    await telegram.cleanup();
    socketIO.io = originalIo;
    memory.db = originalDb;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  });

  let failRequest = false;
  await withServer(
    (req, res) => {
      if (failRequest) {
        res.writeHead(400);
        res.end(`Upstream error for ${req.url} with amount ${chainIn}`);
        return;
      }
      res.end(JSON.stringify({
        chain_stats: { funded_txo_sum: chainIn, spent_txo_sum: chainOut },
      }));
    },
    async () => {
      Object.assign(memory.db, {
        debugLogging: false,
        apiDelay: 0,
        apiParallelLimit: 1,
        telegram: { token: "stub-token", chatId: mainChatId },
        collections: {
          savings: { addresses: [{ address, name: "wallet", monitor }] },
        },
      });
      const pollCollection = async () => {
        enqueue({ collectionName: "savings" });
        await runQueue();
      };
      assert.deepEqual(await telegram.init(), { success: true });
      assert.deepEqual(await editCollection({
        data: { oldName: "savings", notify: { chatId: overrideChatId } },
        io: socketIO.io,
      }), { success: true });
      await pollCollection();
      const record = memory.db.collections.savings.addresses[0];
      assert.equal(record.alerted.chain_in, chainIn);
      assert.equal(record.expect.chain_out, chainOut);
      assert.deepEqual(await editAddress({
        data: { collectionName: "savings", address, name: "renamed", monitor },
        io: socketIO.io,
      }), { success: true });

      failRequest = true;
      await pollCollection();
      const output = lines.join("\n");
      assert.match(output, /auto-accept chain_out for 1BoatS\.\.\.tpyT/);
      assert.match(output, /Telegram alert chain_in for 1BoatS\.\.\.tpyT to override chat/);
      assert.match(output, /Editing address 1BoatS\.\.\.tpyT/);
      assert.match(output, /API error for 1BoatS\.\.\.tpyT: HTTP 400/);
      for (const detail of [address, chainIn, chainOut, "1.23456789", mainChatId, overrideChatId]) {
        assert.ok(!output.includes(detail), `Unexpected log detail: ${detail}`);
      }

      failRequest = false;
      memory.db.debugLogging = true;
      lines.length = 0;
      await pollCollection();
      const debugOutput = lines.join("\n");
      assert.ok(debugOutput.includes(`Balance ${address}: chain (in=${chainIn}, out=${chainOut})`));
      assert.ok(!debugOutput.includes(mainChatId));
      assert.ok(!debugOutput.includes(overrideChatId));
    }
  );
});

const recordRequests = async (api, fn, host = "127.0.0.1") => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, origin: req.headers.origin });
    res.writeHead(200);
    res.end(JSON.stringify({ chain_stats: { funded_txo_sum: 1, spent_txo_sum: 0 } }));
  });
  await new Promise((r) => server.listen(0, host, r));
  const port = server.address().port;
  memory.db = { ...(memory.db || {}), api: api(port) };
  try {
    await fn();
  } finally {
    await new Promise((r) => server.close(r));
  }
  return seen;
};

test("a subpath endpoint keeps its base path, with or without a trailing slash", async () => {
  for (const suffix of ["/mempool", "/mempool/"]) {
    const seen = await recordRequests(
      (port) => `http://127.0.0.1:${port}${suffix}`,
      async () => {
        const r = await getAddressBalance("addr");
        assert.equal(r.error, undefined);
      }
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "/mempool/api/address/addr");
    assert.match(seen[0].origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  }
});

test("a root endpoint requests /api/address without a double slash", async () => {
  for (const suffix of ["", "/"]) {
    const seen = await recordRequests(
      (port) => `http://127.0.0.1:${port}${suffix}`,
      async () => {
        await getAddressBalance("addr");
      }
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "/api/address/addr");
  }
});

test("an IPv6 endpoint is reachable", async (t) => {
  const probe = http.createServer();
  const ipv6 = await new Promise((resolve) => {
    probe.once("error", () => resolve(false));
    probe.listen(0, "::1", () => resolve(true));
  });
  if (!ipv6) {
    t.skip("no IPv6 loopback on this machine");
    return;
  }
  await new Promise((r) => probe.close(r));
  const seen = await recordRequests(
    (port) => `http://[::1]:${port}`,
    async () => {
      const r = await getAddressBalance("addr");
      assert.equal(r.error, undefined);
    },
    "::1"
  );
  assert.equal(seen[0].url, "/api/address/addr");
});

test("a missing or invalid endpoint returns an error instead of throwing", async () => {
  for (const api of [undefined, "", "not a url"]) {
    memory.db = { ...(memory.db || {}), api };
    const r = await getAddressBalance("addr");
    assert.equal(r.error, true);
  }
});
