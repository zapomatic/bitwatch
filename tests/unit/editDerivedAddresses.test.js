import "./setup-data-dir.js";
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

const zeroBalance = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };

const range = (first, last) =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);

// Sets up one saved entry holding the given indices, and edits it
const setupExpanded = (
  context,
  { field, edit, input, derive },
  { indices, active = [], initialAddresses = 5, skip = 0 }
) => {
  const all = derive(30);
  const addresses = indices.map((index) => ({
    ...all[index],
    name: active.includes(index) ? `Cold Vault ${index}` : `Savings ${index}`,
    expect: { ...zeroBalance, chain_in: active.includes(index) ? 100000 : 0 },
    monitor: { ...addressMonitor },
    notify: { chatId: "99999" },
    trackWebsocket: true,
  }));
  const collection = setupLegacy(context, field, {
    ...input,
    name: "Savings",
    initialAddresses,
    skip,
    gapLimit: 2,
    monitor,
    addresses,
  });
  const before = globalThis.structuredClone(addresses);
  return {
    all,
    before,
    async save(changes) {
      const result = await edit({
        data: {
          ...input,
          originalName: "Savings",
          name: "Savings",
          collectionName: "Wallet",
          ...changes,
        },
        io: socketIO.io,
      });
      assert.deepEqual(result, { success: true });
      return collection[field][0];
    },
  };
};

const assertRange = (saved, all, first, last) => {
  assert.deepEqual(
    saved.addresses.map((a) => [a.index, a.address]),
    range(first, last).map((index) => [index, all[index].address])
  );
};

// Queueing for a balance check marks a record
const unmarked = (records) =>
  records.map((record) => {
    const copy = { ...record };
    delete copy.queued;
    return copy;
  });

// The records that were saved before are unchanged; the others are new
const assertPreserved = (saved, before) => {
  for (const record of unmarked(saved.addresses)) {
    const old = before.find((a) => a.index === record.index);
    if (old) assert.deepEqual(record, old);
    else assert.deepEqual(record.expect, zeroBalance);
  }
};

for (const entry of cases) {
  const { field } = entry;

  for (const [title, setup, changes, [first, last]] of [
    [
      "lowering initialAddresses keeps active addresses and their gap",
      { indices: range(0, 9), active: [4, 5] },
      { initialAddresses: 3 },
      [0, 7],
    ],
    [
      "lowering initialAddresses trims an unused entry",
      { indices: range(0, 6) },
      { initialAddresses: 3 },
      [0, 2],
    ],
    [
      "raising skip keeps gap-expanded addresses",
      { indices: range(0, 6), active: [4], initialAddresses: 3 },
      { skip: 1 },
      [1, 6],
    ],
    [
      "lowering skip leaves no unmonitored index",
      { indices: range(10, 15), active: [13], initialAddresses: 3, skip: 10 },
      { skip: 0 },
      [0, 15],
    ],
    [
      "raising skip past every address starts over",
      { indices: range(0, 6), active: [4] },
      { skip: 20, initialAddresses: 3 },
      [20, 22],
    ],
    [
      "activity below the new skip does not extend the range",
      { indices: range(0, 9), active: [4] },
      { skip: 5, initialAddresses: 2 },
      [5, 6],
    ],
    [
      "the gap limit sent with the edit is used",
      { indices: range(0, 6), active: [4] },
      { initialAddresses: 2, gapLimit: 4 },
      [0, 8],
    ],
    [
      "a gap limit of 0 stops at the last used address",
      { indices: range(0, 6), active: [4] },
      { initialAddresses: 2, gapLimit: 0 },
      [0, 4],
    ],
  ]) {
    test(`editing ${field}: ${title}`, async (context) => {
      const { all, before, save } = setupExpanded(context, entry, setup);
      const saved = await save(changes);
      assertRange(saved, all, first, last);
      assertPreserved(saved, before);
      // The count is stored as typed, not as widened for the active addresses
      assert.equal(
        saved.initialAddresses,
        changes.initialAddresses ?? setup.initialAddresses ?? 5
      );
      assert.equal(saved.skip, changes.skip ?? setup.skip ?? 0);
    });
  }

  test(`editing ${field}: lowering initialAddresses keeps an active record without an index`, async (context) => {
    const { all, save } = setupExpanded(context, entry, {
      indices: range(0, 4),
      active: [4],
    });
    const record = {
      address: all[8].address,
      name: "Imported",
      expect: { ...zeroBalance, chain_in: 5 },
      monitor: { ...monitor },
    };
    const unused = { ...record, address: all[9].address, expect: zeroBalance };
    const target = memory.db.collections.Wallet[field][0];
    target.addresses.push({ ...record }, unused);

    const saved = await save({ initialAddresses: 2 });

    assert.deepEqual(unmarked(saved.addresses).at(-1), record);
    assert.deepEqual(
      saved.addresses.map((a) => a.index),
      [...range(0, 6), undefined]
    );
  });
}

test("a changed descriptor or key replaces gap-expanded addresses", async (context) => {
  for (const [entry, changes] of [
    [cases[0], { derivationPath: "m/1" }],
    [cases[1], { descriptor: `pkh(${key}/1/*)` }],
  ]) {
    await context.test(entry.field, async (t) => {
      const { before, save } = setupExpanded(t, entry, {
        indices: range(0, 6),
        active: [4],
      });
      const saved = await save({ ...changes, initialAddresses: 3 });
      assert.deepEqual(saved.addresses.map((a) => a.index), [0, 1, 2]);
      assert.ok(saved.addresses.every((a) => a.address !== before[a.index].address));
      assert.ok(saved.addresses.every((a) => a.expect.chain_in === 0));
    });
  }
});

// Earlier versions saved these, with the same address at every index
const fixed = `pkh(${key}/0/0)`;
const fixedEntry = {
  field: "descriptors",
  edit: editDescriptor,
  input: { descriptor: fixed },
  derive: (count) => deriveAddresses(fixed, 0, count).data,
};

test("renaming a descriptor without a wildcard keeps each repeated record", async (context) => {
  const { before, save } = setupExpanded(context, fixedEntry, {
    indices: range(0, 4),
    active: [2],
  });
  const saved = await save({ name: "Spending" });
  assert.equal(saved.name, "Spending");
  assert.deepEqual(
    unmarked(saved.addresses),
    before.map((record) => ({
      ...record,
      name: record.name.replace("Savings", "Spending"),
    }))
  );
});

test("adding a wildcard keeps the record at the same index as a repeated address", async (context) => {
  const { before, save } = setupExpanded(context, fixedEntry, {
    indices: range(0, 4),
    active: [0],
  });
  const saved = await save({ descriptor });
  assert.deepEqual(unmarked(saved.addresses)[0], before[0]);
  assert.deepEqual(
    saved.addresses.map((a) => a.address),
    deriveAddresses(descriptor, 0, 5).data.map((a) => a.address)
  );
});

test("a descriptor without a wildcard is neither added nor derived again", async (context) => {
  const record = {
    name: "Savings",
    descriptor,
    initialAddresses: 2,
    addresses: cases[1].derive(2),
  };
  const collection = setupLegacy(context, "descriptors", record);
  const saved = { ...record, name: "Fixed", descriptor: fixed };
  collection.descriptors.push(saved);
  const before = globalThis.structuredClone(collection);
  const error = {
    error:
      "Invalid descriptor: Descriptor key path must include a wildcard (*), such as /0/*. To watch a single fixed address, use Add Address.",
  };
  const send = (handler, data) =>
    handler({ data: { collectionName: "Wallet", ...data }, io: socketIO.io });

  assert.deepEqual(
    await send(addDescriptor, { name: "New", descriptor: `wpkh(${key}/0)` }),
    error
  );
  for (const data of [
    { originalName: "Savings", name: "Savings", descriptor: `pkh(${key}/1)` },
    { originalName: "Fixed", name: "Fixed", descriptor: fixed, initialAddresses: 3 },
  ]) {
    assert.deepEqual(await send(editDescriptor, data), error);
  }
  assert.deepEqual(collection, before);
  assert.equal(memory.saveDb.mock.callCount(), 0);
  assert.deepEqual(queue.items, []);
});
