import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import socketIO from "../../server/io/index.js";
import editDescriptor from "../../server/io/editDescriptor.js";
import editExtendedKey from "../../server/io/editExtendedKey.js";
import { deriveExtendedKeyAddresses } from "../../server/lib/deriveExtendedKeyAddresses.js";
import { deriveAddresses } from "../../server/lib/descriptors.js";
import memory from "../../server/lib/memory.js";
import queue from "../../server/lib/queue/index.js";

const key = BIP32Factory(ecc).fromSeed(Buffer.alloc(32, 1)).neutered().toBase58();
const descriptor = `pkh(${key}/0/*)`;
const monitor = {
  chain_in: "alert",
  chain_out: "alert",
  mempool_in: "alert",
  mempool_out: "alert",
};
const addressMonitor = { ...monitor, chain_out: "auto-accept" };
const updatedMonitor = { ...monitor, chain_in: "auto-accept" };

const cases = [
  {
    field: "extendedKeys",
    edit: editExtendedKey,
    input: { key, derivationPath: "m/0" },
    derive: (count) => deriveExtendedKeyAddresses({ key, count }),
  },
  {
    field: "descriptors",
    edit: editDescriptor,
    input: { descriptor },
    derive: (count) => deriveAddresses(descriptor, 0, count).data,
  },
];

for (const { field, edit, input, derive } of cases) {
  test(`editing ${field} preserves derived address records`, async (context) => {
    const addresses = derive(6);
    const originalAddresses = addresses.slice(0, 4).map((addr) => ({
      ...addr,
      name: addr.index === 0 ? "Rent" : `Savings ${addr.index}`,
      expect: { chain_in: 5000, chain_out: 0, mempool_in: 0, mempool_out: 0 },
      actual: { chain_in: 6000 },
      alerted: { chain_in: 6000 },
      notify: { chatId: "555" },
      trackWebsocket: true,
      monitor: { ...addressMonitor },
      queued: true,
    }));
    const parent = {
      ...input,
      name: "Savings",
      initialAddresses: 2,
      skip: 0,
      monitor,
      notify: { chatId: "111" },
      addresses: globalThis.structuredClone(originalAddresses),
    };
    const collection = {
      addresses: [],
      descriptors: [],
      extendedKeys: [],
      [field]: [parent],
    };
    const io = { emit() {} };
    const originalDb = memory.db;
    const originalIo = socketIO.io;
    const originalQueue = queue.items;
    memory.db = { ...originalDb, collections: { Wallet: collection }, monitor };
    socketIO.io = io;
    queue.items = [];
    context.after(() => {
      memory.db = originalDb;
      socketIO.io = originalIo;
      queue.items = originalQueue;
    });

    let saved;
    const saveDb = context.mock.method(memory, "saveDb", () => {
      saved = globalThis.structuredClone(collection[field][0]);
      return true;
    });
    const save = async (changes) => {
      const { name, skip, initialAddresses, monitor } = collection[field][0];
      const result = await edit({
        data: {
          ...input,
          name,
          skip,
          initialAddresses,
          monitor: { ...monitor },
          collectionName: "Wallet",
          ...changes,
        },
        io,
      });
      assert.deepEqual(result, { success: true });
      return saved;
    };

    const chatEdited = await save({ notify: { chatId: "222" } });
    assert.deepEqual(chatEdited.notify, { chatId: "222" });
    assert.deepEqual(chatEdited.addresses, originalAddresses);

    const queueName = field === "extendedKeys" ? "extendedKeyName" : "descriptorName";
    const assertQueued = (name, addresses) => {
      assert.deepEqual(
        queue.items.map((item) => [item.collectionName, item[queueName], item.address]),
        addresses.map(({ address }) => ["Wallet", name, address])
      );
    };
    assertQueued("Savings", chatEdited.addresses);

    const renamed = await save({
      name: "Spending",
      ...(field === "extendedKeys" && { originalName: "Savings" }),
    });
    const renamedAddresses = originalAddresses.map((addr) => ({
      ...addr,
      name: addr.index === 0 ? "Rent" : `Spending ${addr.index}`,
    }));
    assert.deepEqual(renamed.addresses, renamedAddresses);
    assertQueued("Spending", renamed.addresses);

    // Increasing the minimum within the existing range retains gap-limit addresses.
    const increased = await save({ initialAddresses: 3 });
    assert.deepEqual(increased.addresses, renamedAddresses);

    const grown = await save({ initialAddresses: 5 });
    assert.deepEqual(grown.addresses.slice(0, 4), renamedAddresses);
    assert.deepEqual(grown.addresses[4], {
      ...addresses[4],
      name: "Spending 4",
      expect: { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 },
      monitor,
      actual: null,
      error: false,
      errorMessage: null,
      queued: true,
    });
    assert.equal(grown.addresses.length, 5);

    const monitored = await save({ monitor: updatedMonitor });
    assert.deepEqual(monitored.addresses, grown.addresses.map((addr) => ({
      ...addr,
      monitor: updatedMonitor,
    })));

    const shifted = await save({ skip: 1 });
    assert.deepEqual(
      shifted.addresses.map((addr) => addr.address),
      addresses.slice(1).map((addr) => addr.address)
    );
    assert.deepEqual(shifted.addresses.slice(0, 4), monitored.addresses.slice(1));
    assertQueued("Spending", shifted.addresses);

    if (field === "descriptors") {
      const checksummed = await save({
        originalName: "Spending",
        name: "Checking",
        descriptor: `${descriptor}#abcd1234`,
      });
      assert.equal(checksummed.name, "Checking");
      assert.equal(checksummed.descriptor, `${descriptor}#abcd1234`);
      assert.equal(Object.hasOwn(checksummed, "originalName"), false);
      assert.deepEqual(checksummed.addresses, shifted.addresses.map((addr) => ({
        ...addr,
        name: `Checking ${addr.index}`,
      })));

      const changeDescriptor = `pkh(${key}/1/*)`;
      const changed = await save({
        originalName: "Checking",
        descriptor: changeDescriptor,
      });
      const expected = deriveAddresses(changeDescriptor, 0, 5, 1);
      assert.equal(expected.success, true);
      assert.deepEqual(
        changed.addresses.map((addr) => addr.address),
        expected.data.map((addr) => addr.address)
      );
      assert.equal(changed.addresses.some((addr) => addr.notify?.chatId === "555"), false);

      collection.descriptors.push({ ...parent, name: "Other" });
      const beforeConflicts = globalThis.structuredClone(memory.db.collections);
      const saveCount = saveDb.mock.callCount();
      for (const [changes, error] of [
        [{ name: "Other" }, "Another descriptor with this name already exists"],
        [{ descriptor }, "Another descriptor with this descriptor string already exists"],
      ]) {
        const result = await editDescriptor({
          data: {
            collectionName: "Wallet",
            originalName: "Checking",
            name: "Checking",
            descriptor: changeDescriptor,
            ...changes,
          },
          io,
        });
        assert.deepEqual(result, { error });
        assert.deepEqual(memory.db.collections, beforeConflicts);
        assert.equal(saveDb.mock.callCount(), saveCount);
      }
    }
  });
}
