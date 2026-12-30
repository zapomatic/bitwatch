import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import memory from "../../server/lib/memory.js";
import getAddressBalance from "../../server/lib/getAddressBalance.js";

// Runs fn against a local server bound to 127.0.0.1. Sockets are tracked so a
// server that deliberately never finishes its reply can still be closed.
const withServer = async (handler, fn) => {
  const sockets = new Set();
  const server = http.createServer(handler);
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  memory.db = {
    ...(memory.db || {}),
    api: `http://127.0.0.1:${server.address().port}`,
  };
  try {
    await fn();
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
};

test("no reply at all settles with a timeout error", async () => {
  await withServer(
    () => {
      // Accept the request and never respond.
    },
    async () => {
      const r = await getAddressBalance("addr", null, undefined, {
        timeoutMs: 150,
      });
      assert.equal(r.error, true);
      assert.match(r.message, /timed out/);
      assert.equal(r.actual, undefined);
    }
  );
});

test("reply stalled mid-body settles with a timeout error", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"chain_stats":{"funded_txo_sum":');
      // Never send the rest of the body or end the response.
    },
    async () => {
      const r = await getAddressBalance("addr", null, undefined, {
        timeoutMs: 150,
      });
      assert.equal(r.error, true);
      assert.match(r.message, /timed out/);
      assert.equal(r.actual, undefined);
    }
  );
});

test("timeout settles exactly once with no unhandled rejection", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    await withServer(
      () => {},
      async () => {
        const r = await getAddressBalance("addr", null, undefined, {
          timeoutMs: 100,
        });
        assert.equal(r.error, true);
        // Give any late "error"/"aborted" events from the destroyed socket time to fire.
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    );
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
