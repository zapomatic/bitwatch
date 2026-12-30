import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import socketIO from "../../server/io/index.js";
import addDescriptor from "../../server/io/addDescriptor.js";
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

    const saveDb = context.mock.method(memory, "saveDb", () => true);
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
      return globalThis.structuredClone(collection[field][0]);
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

const setupLegacy = (context, field, record) => {
  const originalDb = memory.db;
  const originalIo = socketIO.io;
  const originalQueue = queue.items;
  const collection = { addresses: [], descriptors: [], extendedKeys: [] };
  if (record) collection[field] = [record];
  memory.db = { ...originalDb, collections: { Wallet: collection }, monitor };
  socketIO.io = { emit() {} };
  queue.items = [];
  context.after(() => {
    memory.db = originalDb;
    socketIO.io = originalIo;
    queue.items = originalQueue;
  });
  context.mock.method(memory, "saveDb", () => true);
  return collection;
};

for (const { field, edit, input, derive } of cases) {
  // Earlier versions stored these values with the whitespace that was pasted
  const padded = Object.fromEntries(
    Object.entries(input).map(([name, value]) => [name, ` ${value}\n`])
  );
  const legacy = () => ({
    ...padded,
    name: "Savings ",
    initialAddresses: 2,
    skip: 0,
    gapLimit: 2,
    monitor,
    addresses: derive(4).map((addr) => ({
      ...addr,
      name: `Savings  ${addr.index}`,
      expect: { chain_in: 5000, chain_out: 0, mempool_in: 0, mempool_out: 0 },
      monitor: { ...monitor },
    })),
  });

  for (const [title, sent] of [
    ["with the original name", { originalName: "Savings ", name: "Savings" }],
    ["sent back as stored", { ...padded, name: "Savings " }],
    ["with a trimmed original name", { originalName: "Savings", name: "Savings" }],
  ]) {
    test(`editing untrimmed ${field} ${title} keeps every address`, async (context) => {
      const record = legacy();
      const { addresses } = globalThis.structuredClone(record);
      const collection = setupLegacy(context, field, record);
      const queueName = field === "extendedKeys" ? "extendedKeyName" : "descriptorName";
      queue.items = addresses.map(({ address }) => ({
        address,
        collectionName: "Wallet",
        [queueName]: "Savings ",
      }));

      const result = await edit({
        data: { ...input, collectionName: "Wallet", ...sent },
        io: socketIO.io,
      });

      assert.deepEqual(result, { success: true });
      const [saved] = collection[field];
      assert.equal(saved.name, "Savings");
      for (const [name, value] of Object.entries(input)) {
        assert.equal(saved[name], value);
      }
      assert.deepEqual(
        saved.addresses.map((a) => [a.address, a.name, a.expect]),
        addresses.map((a) => [a.address, `Savings ${a.index}`, a.expect])
      );
      assert.deepEqual(
        queue.items.map((item) => item[queueName]),
        addresses.map(() => "Savings")
      );
    });
  }
}

test("an exact original name wins over one differing by whitespace", async (context) => {
  const record = (name) => ({ name, descriptor, addresses: derive(1) });
  const derive = cases[1].derive;
  const collection = setupLegacy(context, "descriptors");
  collection.descriptors = [
    record("Savings"),
    { ...record("Savings "), descriptor: `pkh(${key}/1/*)` },
  ];
  const before = globalThis.structuredClone(collection.descriptors[0]);

  const result = await editDescriptor({
    data: {
      collectionName: "Wallet",
      originalName: "Savings ",
      name: "Change",
      descriptor: `pkh(${key}/1/*)`,
    },
    io: socketIO.io,
  });

  assert.deepEqual(result, { success: true });
  assert.deepEqual(collection.descriptors[0], before);
  assert.equal(collection.descriptors[1].name, "Change");
});

test("descriptors are trimmed and whitespace variants are duplicates", async (context) => {
  const collection = setupLegacy(context, "descriptors");
  const send = (handler, data) =>
    handler({ data: { collectionName: "Wallet", ...data }, io: socketIO.io });

  assert.deepEqual(
    await send(addDescriptor, { name: " Savings\n", descriptor: `\t${descriptor} \n` }),
    { success: true }
  );
  const [added] = collection.descriptors;
  assert.deepEqual(
    [added.name, added.descriptor, added.addresses[0].name],
    ["Savings", descriptor, "Savings 0"]
  );
  assert.ok(queue.items.every((item) => item.descriptorName === "Savings"));

  const other = `pkh(${key}/1/*)`;
  assert.deepEqual(
    await send(addDescriptor, { name: "Change", descriptor: other }),
    { success: true }
  );
  const before = globalThis.structuredClone(collection.descriptors);
  for (const data of [
    { name: "Again", descriptor },
    { name: "Again", descriptor: ` ${descriptor}\n` },
    { name: " Savings ", descriptor: `pkh(${key}/2/*)` },
  ]) {
    assert.match((await send(addDescriptor, data)).error, /already/);
    assert.match(
      (await send(editDescriptor, { ...data, originalName: "Change" })).error,
      /already/
    );
  }
  for (const data of [
    { name: " ", descriptor },
    { name: "Blank", descriptor: "\n " },
  ]) {
    assert.equal((await send(addDescriptor, data)).error, "Missing required fields");
  }
  assert.deepEqual(collection.descriptors, before);

  assert.deepEqual(
    await send(editDescriptor, {
      originalName: "Change",
      name: " Spare ",
      descriptor: ` pkh(${key}/2/*)\n`,
    }),
    { success: true }
  );
  assert.deepEqual(
    [collection.descriptors[1].name, collection.descriptors[1].descriptor],
    ["Spare", `pkh(${key}/2/*)`]
  );

  // A record saved untrimmed by an earlier version still counts as a duplicate
  collection.descriptors[0].name = "Savings ";
  collection.descriptors[0].descriptor = `${descriptor}\n`;
  for (const data of [
    { name: "Savings", descriptor: other },
    { name: "Again", descriptor },
  ]) {
    assert.match((await send(addDescriptor, data)).error, /already/);
  }
});
