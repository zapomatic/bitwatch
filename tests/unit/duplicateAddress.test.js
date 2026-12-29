import assert from "node:assert/strict";
import { test } from "node:test";
import "../../server/io/index.js";
import editAddress from "../../server/io/editAddress.js";
import saveExpected from "../../server/io/saveExpected.js";
import detectBalanceChanges from "../../server/lib/detectBalanceChanges.js";
import getAddressObj from "../../server/lib/getAddressObj.js";
import memory from "../../server/lib/memory.js";
import mempool from "../../server/lib/mempool.js";

const address = "bc1qduplicate";
const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const balance = { ...zero, chain_in: 5000 };
const monitor = {
  chain_in: "auto-accept",
  chain_out: "alert",
  mempool_in: "alert",
  mempool_out: "alert",
};
const entry = (name) => ({
  address,
  name,
  monitor: { ...monitor },
  expect: { ...zero },
  actual: { ...balance },
});

for (const [field, nameKey] of [
  ["extendedKeys", "extendedKeyName"],
  ["descriptors", "descriptorName"],
]) {
  test(`an address also under ${field} changes only the entry used`, async (context) => {
    const collection = {
      addresses: [{ ...entry("Standalone"), trackWebsocket: true }],
      extendedKeys: [],
      descriptors: [],
      [field]: [{ name: "Savings", addresses: [entry("Derived")] }],
    };
    const originalDb = memory.db;
    memory.db = { ...originalDb, collections: { Wallet: collection } };
    context.after(() => {
      memory.db = originalDb;
    });
    context.mock.method(memory, "saveDb", () => true);
    const retrack = context.mock.method(
      mempool,
      "updateTrackedAddresses",
      () => true
    );
    const untrack = context.mock.method(mempool, "untrackAddress", () => true);

    const standalone = collection.addresses[0];
    const derived = collection[field][0].addresses[0];
    const untouched = globalThis.structuredClone(standalone);
    const io = { emit() {} };
    const data = { collectionName: "Wallet", address, [nameKey]: "Savings" };

    // Auto-accept updates the record it is given, as handleBalanceUpdate does.
    const found = getAddressObj(data);
    detectBalanceChanges(address, balance, "Wallet", found.address);
    assert.equal(derived.expect.chain_in, 5000);
    assert.deepEqual(standalone, untouched);

    derived.expect = { ...zero };
    assert.deepEqual(
      await saveExpected({ data: { ...data, actual: balance }, io }),
      { success: true }
    );
    assert.deepEqual(derived.expect, balance);
    assert.deepEqual(standalone, untouched);

    assert.deepEqual(
      await editAddress({
        data: { ...data, name: "Renamed", monitor, trackWebsocket: false },
        io,
      }),
      { success: true }
    );
    assert.equal(collection[field][0].addresses[0].name, "Renamed");
    assert.deepEqual(standalone, untouched);
    // An untracked entry stays untracked without dropping the standalone's.
    assert.equal(retrack.mock.callCount(), 0);
    assert.equal(untrack.mock.callCount(), 0);
  });
}
