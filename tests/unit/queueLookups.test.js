import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import socketIO from "../../server/io/index.js";
import memory from "../../server/lib/memory.js";
import enqueue from "../../server/lib/queue/enqueue.js";
import queue from "../../server/lib/queue/index.js";
import remove from "../../server/lib/queue/remove.js";

const records = (...addresses) => addresses.map((address) => ({ address }));
const addresses = () => queue.items.map(({ address }) => address);

beforeEach(() => {
  socketIO.io = { emit: () => {} };
  memory.db = {
    ...memory.db,
    collections: { Main: { addresses: records("a", "b", "c") } },
  };
  queue.items = [];
});

test("appends new addresses in order and skips those already waiting", () => {
  enqueue({ collectionName: "Main", address: "b" });
  const waiting = queue.items[0];
  enqueue({ collectionName: "Main" });
  assert.deepEqual(addresses(), ["b", "a", "c"]);
  assert.equal(queue.items[0], waiting);
});

test("first: true moves waiting copies to the front", () => {
  memory.db.collections.Main.addresses.push({ address: "d" });
  enqueue({ collectionName: "Main" });
  enqueue({ collectionName: "Main", address: "c" }, { first: true });
  assert.deepEqual(addresses(), ["c", "a", "b", "d"]);
  enqueue({ collectionName: "Main" }, { first: true });
  assert.deepEqual(addresses(), ["a", "b", "c", "d"]);
});

test("testResponse separates items by identity, and falsy values are equal", () => {
  const response = { id: 1 };
  const send = (testResponse, options) =>
    enqueue({ collectionName: "Main", address: "a", testResponse }, options);
  send(undefined);
  send(null);
  send("");
  assert.equal(queue.items.length, 1);
  send(response);
  send(response);
  send({ id: 1 });
  assert.equal(queue.items.length, 3);
  send(response, { first: true });
  assert.equal(queue.items.length, 3);
  assert.equal(queue.items[0].testResponse, response);
});

test("the same address in other keys and oddly named collections stays separate", () => {
  const address = records("a");
  memory.db.collections = {
    'x","y': { addresses: records("a") },
    "x/y": {
      addresses: records("a"),
      extendedKeys: [{ name: "z", addresses: address }],
      descriptors: [{ name: "z", addresses: records("a") }],
    },
    x: { extendedKeys: [{ name: "y", addresses: records("a") }] },
    "x,y": { addresses: records("a") },
  };
  for (const collectionName of Object.keys(memory.db.collections)) {
    enqueue({ collectionName });
  }
  assert.equal(queue.items.length, 6);

  remove([
    { address: "a", collectionName: "x/y", extendedKeyName: "z" },
    { address: "a", collectionName: "x,y" },
  ]);
  assert.deepEqual(
    queue.items.map((item) => [
      item.collectionName,
      item.extendedKeyName,
      item.descriptorName,
    ]),
    [
      ['x","y', undefined, undefined],
      ["x/y", undefined, undefined],
      ["x/y", undefined, "z"],
      ["x", "y", undefined],
    ]
  );
});

test("remove drops every copy whatever its testResponse", () => {
  enqueue({ collectionName: "Main" });
  enqueue({ collectionName: "Main", address: "a", testResponse: "stub" });
  remove([{ address: "a", collectionName: "Main" }]);
  assert.deepEqual(addresses(), ["b", "c"]);
});

test("bulk enqueue flags the listed records without searching for each address", (t) => {
  const rows = memory.db.collections.Main.addresses;
  const find = t.mock.fn(Array.prototype.find);
  rows.find = find;
  enqueue({ collectionName: "Main" });
  assert.equal(find.mock.callCount(), 0);
  assert.ok(rows.every((record) => record.queued));
});

test("a repeated address is queued once and only its first record is flagged", () => {
  const rows = records("a", "a");
  memory.db.collections.Main.addresses = rows;
  enqueue({ collectionName: "Main" });
  assert.deepEqual(addresses(), ["a"]);
  assert.deepEqual(rows.map(({ queued }) => queued), [true, undefined]);
});

test("enqueues a list too long to spread into function arguments", () => {
  memory.db.collections.Main.addresses = Array.from(
    { length: 200_000 },
    (_, i) => ({ address: `address${i}` })
  );
  enqueue({ collectionName: "Main" });
  enqueue({ collectionName: "Main" }, { first: true });
  assert.equal(queue.items.length, 200_000);
});
