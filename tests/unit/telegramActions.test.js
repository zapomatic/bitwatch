import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import memory from "../../server/lib/memory.js";
import socketIO from "../../server/io/index.js";
import {
  acceptChanges,
  formatAddressLink,
  getAddressMessage,
  getStatusMessage,
} from "../../server/lib/telegramActions.js";

const balance = (chain_in) => ({
  chain_in,
  chain_out: 0,
  mempool_in: 0,
  mempool_out: 0,
});

const healthy = () => ({
  address: "addr-healthy",
  name: "Healthy",
  expect: balance(0),
  actual: balance(5000),
  error: false,
  errorMessage: null,
});
const failed = (errorMessage = "API error: 502 <html>Bad & gateway</html>") => ({
  address: "addr-failed",
  name: "Failed",
  expect: balance(5000),
  actual: null,
  error: true,
  errorMessage,
});
const unchecked = () => ({
  address: "addr-unchecked",
  name: "Unchecked",
  expect: balance(0),
  actual: null,
  error: false,
  errorMessage: null,
});

const useAddresses = (...addresses) => {
  memory.db.collections = { Cold: { addresses } };
};

let originalDb;
let originalSave;
let originalIo;
beforeEach(() => {
  originalDb = memory.db;
  originalSave = memory.saveDb;
  originalIo = socketIO.io;
  memory.db = { ...originalDb, collections: {} };
  memory.saveDb = () => true;
  socketIO.io = { emit() {} };
});
afterEach(() => {
  memory.db = originalDb;
  memory.saveDb = originalSave;
  socketIO.io = originalIo;
});

test("status reports failed checks with the first escaped reason", () => {
  useAddresses(healthy(), failed(), unchecked());
  const message = getStatusMessage();
  assert.match(message, /⚠️ Failed checks: 1 of 3\n/);
  assert.match(message, /502 &lt;html&gt;Bad &amp; gateway&lt;\/html&gt;/);
  assert.match(message, /Pending changes: 1/);
});

test("status cuts a long failure reason to 200 characters", () => {
  useAddresses(failed(`${"<".repeat(200)}tail`));
  const message = getStatusMessage();
  assert.ok(message.includes(`\n${"&lt;".repeat(200)}`));
  assert.doesNotMatch(message, /tail/);
});

test("status is unchanged when no check has failed", () => {
  useAddresses(healthy());
  assert.equal(
    getStatusMessage(),
    [
      "<b>Bitwatch Status</b>",
      "Collections: 1",
      "Tracked addresses: 1",
      "Pending changes: 1",
      "",
      "- Cold/Healthy",
    ].join("\n")
  );
});

test("address shows the failure instead of zero balances", () => {
  useAddresses(failed());
  const { message } = getAddressMessage("Failed");
  assert.match(message, /Last check failed: API error: 502 &lt;html&gt;/);
  assert.doesNotMatch(message, /<b>Actual<\/b>/);
  assert.doesNotMatch(message, /Chain In: 0 sats/);
  assert.match(message, /<b>Expected<\/b>\nChain In: 5,000 sats/);
});

test("address says an unchecked address has not been checked", () => {
  useAddresses(unchecked());
  const { message } = getAddressMessage("Unchecked");
  assert.match(message, /\nNot checked yet\n/);
  assert.doesNotMatch(message, /<b>Actual<\/b>/);
});

test("address shows balances for a healthy address", () => {
  useAddresses(healthy());
  const { message } = getAddressMessage("Healthy");
  assert.match(message, /<b>Actual<\/b>\nChain In: 5,000 sats/);
  assert.doesNotMatch(message, /Last check failed|Not checked/);
});

test("accept refuses a failed address as a failed check", () => {
  const address = failed();
  const expected = { ...address.expect };
  useAddresses(address);
  assert.equal(
    acceptChanges(address.name).message,
    "Cold/Failed: balance could not be checked, so nothing was accepted."
  );
  assert.deepEqual(address.expect, expected);
});

test("accept refuses an unchecked address as not checked yet", () => {
  const address = unchecked();
  const expected = { ...address.expect };
  useAddresses(address);
  assert.equal(
    acceptChanges(address.name).message,
    "Cold/Unchecked: not checked yet, so nothing was accepted."
  );
  assert.deepEqual(address.expect, expected);
});

test("accept all says how many addresses were skipped", () => {
  useAddresses(healthy(), failed(), unchecked());
  assert.equal(
    acceptChanges("all").message,
    "Accepted 1 pending balance change.\nSkipped 1 address whose balance could not be checked.\nSkipped 1 address not checked yet."
  );
});

test("accept all reports only failed addresses when none are unchecked", () => {
  useAddresses(healthy(), failed(), { ...failed(), address: "addr-failed-2", name: "Failed2" });
  assert.equal(
    acceptChanges("all").message,
    "Accepted 1 pending balance change.\nSkipped 2 addresses whose balance could not be checked."
  );
});

test("accept all reports only unchecked addresses when none failed", () => {
  useAddresses(healthy(), unchecked());
  assert.equal(
    acceptChanges("all").message,
    "Accepted 1 pending balance change.\nSkipped 1 address not checked yet."
  );
});

test("accept all reports nothing skipped when every address is checked", () => {
  useAddresses(healthy());
  assert.equal(
    acceptChanges("all").message,
    "Accepted 1 pending balance change."
  );
});

test("accept is unchanged for a healthy address", () => {
  useAddresses(healthy());
  assert.equal(
    acceptChanges("all").message,
    "Accepted 1 pending balance change."
  );
  assert.equal(
    acceptChanges("Healthy").message,
    "Cold/Healthy has no pending changes."
  );
});

test("address links ignore whitespace and trailing slashes in the API URL", () => {
  memory.db.telegram = {};
  memory.db.api = "  http://node.local:3006// ";
  assert.equal(
    formatAddressLink("addr"),
    '<a href="http://node.local:3006/address/addr">addr</a>'
  );
  memory.db.api = "   ";
  assert.match(formatAddressLink("addr"), /"https:\/\/mempool\.space\/address\/addr"/);
});
