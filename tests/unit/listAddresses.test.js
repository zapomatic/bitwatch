import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import listAddresses from "../../server/lib/listAddresses.js";
import memory from "../../server/lib/memory.js";

const setup = (t) => {
  const root = { address: "shared", name: "Root" };
  const key = { address: "shared", name: "Key address" };
  const descriptor = { address: "shared", name: "Descriptor address" };
  const other = { address: "other", name: "Other address" };
  const originalDb = memory.db;
  memory.db = {
    collections: {
      wallet: {
        addresses: [root],
        extendedKeys: [{ name: "derived", addresses: [key] }, { name: "empty" }],
        descriptors: [{ name: "derived", addresses: [descriptor] }],
      },
      backup: { addresses: [other] },
      empty: {},
    },
  };
  t.after(() => {
    memory.db = originalDb;
  });
  return { root, key, descriptor, other };
};

test("lists collection addresses in order with their locations and stored references", (t) => {
  const { root, key, descriptor, other } = setup(t);
  const wallet = [
    { collectionName: "wallet", address: root },
    { collectionName: "wallet", extendedKeyName: "derived", address: key },
    { collectionName: "wallet", descriptorName: "derived", address: descriptor },
  ];

  const items = listAddresses({ collectionName: "wallet" });
  assert.deepEqual(items, wallet);
  assert.equal(items[0].address, root);
  assert.equal(items[1].address, key);
  assert.equal(items[2].address, descriptor);
  assert.deepEqual(listAddresses(), [
    ...wallet,
    { collectionName: "backup", address: other },
  ]);
});

test("scopes a collection to the selected key or descriptor", (t) => {
  const { key, descriptor } = setup(t);
  assert.deepEqual(
    listAddresses({ collectionName: "wallet", extendedKeyName: "derived" }),
    [{ collectionName: "wallet", extendedKeyName: "derived", address: key }]
  );
  assert.deepEqual(
    listAddresses({ collectionName: "wallet", descriptorName: "derived" }),
    [{ collectionName: "wallet", descriptorName: "derived", address: descriptor }]
  );
  assert.deepEqual(
    listAddresses({ collectionName: "wallet", extendedKeyName: "empty" }),
    []
  );
  assert.deepEqual(
    listAddresses({ collectionName: "backup", descriptorName: "derived" }),
    []
  );
  assert.deepEqual(listAddresses({ collectionName: "missing" }), []);
});
