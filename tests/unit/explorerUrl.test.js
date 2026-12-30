import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CONFIG,
  PRIVATE_CONFIG,
  getExplorerUrl,
} from "../../client/src/config.js";

const link = (config) => getExplorerUrl(config, "umbrel.local");

test("blank or missing Mempool UI follows a local API Endpoint", () => {
  const api = "http://192.168.1.5:3006";
  assert.equal(link({ api, mempoolUI: "" }), api);
  assert.equal(link({ api }), api);
});

test("changing only the API Endpoint of the default config links there", () => {
  const api = "http://node.local:3006";
  assert.equal(link({ ...DEFAULT_CONFIG, api }), api);
});

test("Umbrel and public presets link where they did before", () => {
  assert.equal(link(PRIVATE_CONFIG), "http://umbrel.local:3006");
  assert.equal(link(DEFAULT_CONFIG), "https://mempool.space");
  assert.equal(link({}), "https://mempool.space");
});

test("an explicit Mempool UI wins", () => {
  const mempoolUI = "https://explorer.example";
  assert.equal(link({ ...PRIVATE_CONFIG, mempoolUI }), mempoolUI);
});

test("stored URLs are trimmed and lose trailing slashes", () => {
  const url = "https://explorer.example";
  assert.equal(link({ mempoolUI: `  ${url}//  ` }), url);
  assert.equal(link({ api: ` ${url}/ `, mempoolUI: "" }), url);
});

test("whitespace-only values are treated as blank", () => {
  const api = "http://node.local:3006";
  assert.equal(link({ api, mempoolUI: "   " }), api);
  assert.equal(link({ api: "  ", mempoolUI: " " }), "https://mempool.space");
});
