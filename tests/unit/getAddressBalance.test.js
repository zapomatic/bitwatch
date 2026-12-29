import assert from "node:assert/strict";
import { test } from "node:test";
import http from "node:http";
import memory from "../../server/lib/memory.js";
import getAddressBalance from "../../server/lib/getAddressBalance.js";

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
