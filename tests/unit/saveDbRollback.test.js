import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { beforeEach, test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import socketIO from "../../server/io/index.js";
import addAddress from "../../server/io/addAddress.js";
import addCollection from "../../server/io/addCollection.js";
import addDescriptor from "../../server/io/addDescriptor.js";
import addExtendedKey from "../../server/io/addExtendedKey.js";
import deleteHandler from "../../server/io/delete.js";
import editAddress from "../../server/io/editAddress.js";
import editCollection from "../../server/io/editCollection.js";
import editDescriptor from "../../server/io/editDescriptor.js";
import editExtendedKey from "../../server/io/editExtendedKey.js";
import importCollections from "../../server/io/importCollections.js";
import saveConfig from "../../server/io/saveConfig.js";
import saveExpected from "../../server/io/saveExpected.js";
import saveIntegrations from "../../server/io/saveIntegrations.js";
import { deriveExtendedKeyAddresses } from "../../server/lib/deriveExtendedKeyAddresses.js";
import { deriveAddresses } from "../../server/lib/descriptors.js";
import memory from "../../server/lib/memory.js";
import mempool from "../../server/lib/mempool.js";
import queue, { activeItems } from "../../server/lib/queue/index.js";
import telegram from "../../server/lib/telegram.js";
import { acceptChanges } from "../../server/lib/telegramActions.js";

const publicKey = (seed) =>
  BIP32Factory(ecc).fromSeed(Buffer.alloc(32, seed)).neutered().toBase58();
const [key, otherKey] = [publicKey(1), publicKey(2)];
const descriptor = `pkh(${key}/0/*)`;
const newAddress = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
const monitor = {
  chain_in: "alert",
  chain_out: "alert",
  mempool_in: "alert",
  mempool_out: "alert",
};
const newMonitor = { ...monitor, chain_in: "auto-accept" };
const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const record = (address, name, extra) => ({
  address,
  name,
  expect: { ...zero },
  actual: { ...zero, chain_in: 10 },
  monitor: { ...monitor },
  trackWebsocket: true,
  ...extra,
});
const group = (name, addresses, extra) => ({
  name,
  initialAddresses: 2,
  skip: 0,
  monitor: { ...monitor },
  addresses: addresses.map(({ address, index }) =>
    record(address, `${name} ${index}`, { index })
  ),
  ...extra,
});

const io = { emit: () => {} };
const tmpFile = `${memory.dbFile}.tmp`;
// A directory at the temporary path makes the write fail, like a full disk.
const blockSaves = (t) => {
  t.mock.method(console, "error", () => {});
  fs.mkdirSync(tmpFile);
  const unblock = () => fs.rmSync(tmpFile, { recursive: true, force: true });
  t.after(unblock);
  return unblock;
};
const readDb = () => fs.readFileSync(memory.dbFile, "utf8");

const keyAddress = () => memory.db.collections.Wallet.extendedKeys[0].addresses[0].address;
const descAddress = () => memory.db.collections.Wallet.descriptors[0].addresses[0].address;

beforeEach(() => {
  memory.db = {
    api: "http://127.0.0.1:1",
    apiDelay: 5000,
    apiParallelLimit: 1,
    debugLogging: false,
    monitor: { ...monitor },
    telegram: { token: "123:secret", chatId: "1" },
    collections: {
      Wallet: {
        addresses: [record("root-address", "Rent")],
        extendedKeys: [
          group("Key", deriveExtendedKeyAddresses({ key, count: 2 }), {
            key,
            derivationPath: "m/0",
          }),
        ],
        descriptors: [group("Desc", deriveAddresses(descriptor, 0, 2).data, { descriptor })],
      },
      Other: { addresses: [], extendedKeys: [], descriptors: [] },
    },
  };
  queue.items = [
    { collectionName: "Wallet", address: "root-address" },
    { collectionName: "Wallet", extendedKeyName: "Key", address: keyAddress() },
    { collectionName: "Wallet", descriptorName: "Desc", address: descAddress() },
  ];
  activeItems.clear();
  assert.equal(memory.saveDb(), true);
});

const handle = (handler, data) => () =>
  handler({ data: globalThis.structuredClone(data), io });
const remove = (data) => () =>
  deleteHandler({ data: { collectionName: "Wallet", ...data() }, io });
const added = { collectionName: "New", name: "Added" };

const actions = {
  saveConfig: handle(saveConfig, {
    api: "http://127.0.0.1:2",
    apiDelay: 9999,
    apiParallelLimit: 7,
    debugLogging: true,
    mempoolUI: "http://127.0.0.1:3",
    monitor: newMonitor,
    updateAllAddresses: true,
  }),
  "delete address": remove(() => ({ address: "root-address" })),
  "delete extended key address": remove(() => ({ extendedKeyName: "Key", address: keyAddress() })),
  "delete descriptor address": remove(() => ({ descriptorName: "Desc", address: descAddress() })),
  "delete extended key": remove(() => ({ extendedKeyName: "Key" })),
  "delete descriptor": remove(() => ({ descriptorName: "Desc" })),
  "delete collection": remove(() => ({})),
  importCollections: handle(importCollections, { collections: { Empty: { addresses: [] } } }),
  addAddress: handle(addAddress, { ...added, address: newAddress, trackWebsocket: true }),
  editAddress: handle(editAddress, {
    collectionName: "Wallet",
    address: "root-address",
    name: "Renamed",
    monitor: newMonitor,
    trackWebsocket: false,
  }),
  addCollection: handle(addCollection, { collectionName: "New" }),
  editCollection: handle(editCollection, {
    oldName: "Wallet",
    newName: "Renamed",
    notify: { chatId: "2" },
  }),
  addExtendedKey: handle(addExtendedKey, {
    ...added,
    key: otherKey,
    derivationPath: "m/0",
    initialAddresses: 2,
    monitor,
  }),
  editExtendedKey: handle(editExtendedKey, {
    collectionName: "Wallet",
    originalName: "Key",
    name: "Renamed",
    key,
    derivationPath: "m/0",
  }),
  addDescriptor: handle(addDescriptor, {
    ...added,
    descriptor: `pkh(${otherKey}/0/*)`,
    initialAddresses: 2,
    monitor,
  }),
  editDescriptor: handle(editDescriptor, {
    collectionName: "Wallet",
    originalName: "Desc",
    name: "Renamed",
    descriptor,
  }),
  saveExpected: handle(saveExpected, {
    collectionName: "Wallet",
    address: "root-address",
    expect: { chain_in: 10 },
  }),
  saveIntegrations: handle(saveIntegrations, { telegram: { chatId: "2" } }),
  "Telegram /accept": async () => acceptChanges("Rent"),
  "Telegram /accept all": async () => acceptChanges("all"),
};

for (const [name, action] of Object.entries(actions)) {
  test(`a failed save leaves nothing changed: ${name}`, async (t) => {
    const emit = t.mock.fn();
    const originalIo = socketIO.io;
    socketIO.io = { emit };
    t.after(() => (socketIO.io = originalIo));
    const handlerEmit = t.mock.method(io, "emit");
    const tracking = t.mock.method(mempool, "updateTrackedAddresses", () => true);
    const reconnect = t.mock.method(mempool, "reconnect", () => {});
    t.mock.method(telegram, "init", async () => ({ success: true }));

    const before = globalThis.structuredClone(memory.db);
    const items = globalThis.structuredClone(queue.items);
    const file = readDb();
    const unblock = blockSaves(t);

    const result = await action();

    assert.match(result.error ?? result.message, /Failed to save|Could not save/);
    assert.deepEqual(memory.db, before);
    assert.deepEqual(queue.items, items);
    for (const mock of [emit, handlerEmit, tracking, reconnect]) {
      assert.equal(mock.mock.callCount(), 0);
    }

    unblock();
    assert.equal(memory.saveDb(), true);
    assert.equal(readDb(), file);

    // The same action does change the database once saving works again.
    const retried = await action();
    assert.equal(retried.error, undefined);
    assert.notEqual(readDb(), file);
  });
}

test("a failed save keeps the same records, in the same order", async (t) => {
  const { collections } = memory.db;
  const wallet = collections.Wallet;
  const root = wallet.addresses[0];
  const alerted = (root.alerted = { ...zero });
  const before = JSON.stringify(memory.db);
  blockSaves(t);

  await actions.editCollection();
  await actions.saveExpected();
  await actions["delete collection"]();
  await actions.importCollections();
  await actions.saveConfig();

  assert.equal(JSON.stringify(memory.db), before);
  assert.equal(memory.db.collections, collections);
  assert.equal(collections.Wallet, wallet);
  assert.equal(wallet.addresses[0], root);
  assert.equal(root.alerted, alerted);
});

test("commit restores memory.db and rethrows when the change throws", (t) => {
  const saveDb = t.mock.method(memory, "saveDb");
  const before = JSON.stringify(memory.db);

  assert.throws(
    () =>
      memory.commit(() => {
        delete memory.db.collections.Wallet;
        throw new Error("broken change");
      }),
    /broken change/
  );

  assert.equal(JSON.stringify(memory.db), before);
  assert.equal(saveDb.mock.callCount(), 0);
});

test("a rejected add does not create its collection", async () => {
  const before = globalThis.structuredClone(memory.db);
  const data = { ...added, monitor, derivationPath: "m/0" };

  await assert.rejects(addExtendedKey({ data: { ...data, key: "not-a-key" }, io }));
  const result = await addDescriptor({ data: { ...data, descriptor: "not-a-descriptor" }, io });

  assert.ok(result.error);
  assert.deepEqual(memory.db, before);
});

// Holds each Telegram cleanup open until the test releases it
const holdCleanup = (t) => {
  const releases = [];
  t.mock.method(telegram, "cleanup", () => new Promise((resolve) => releases.push(resolve)));
  t.mock.method(telegram, "init", async () => ({ success: true }));
  return releases;
};
const clear = (chatId) => saveIntegrations({ data: { telegram: { token: "", chatId } } });

for (const newerFirst of [true, false]) {
  test(`overlapping failed integration saves restore the saved settings (${newerFirst ? "newer" : "older"} fails first)`, async (t) => {
    const releases = holdCleanup(t);
    const saved = memory.db.telegram;
    blockSaves(t);

    const saves = [clear("2"), clear("3")];
    for (const index of newerFirst ? [1, 0] : [0, 1]) {
      releases[index]();
      await saves[index];
    }

    assert.equal(memory.db.telegram, saved);
  });
}

test("a failed integration save leaves newer pending settings in place", async (t) => {
  const releases = holdCleanup(t);
  const unblock = blockSaves(t);

  const older = clear("2");
  const newer = clear("3");
  releases[0]();
  await older;
  assert.equal(memory.db.telegram.chatId, "3");

  unblock();
  releases[1]();
  assert.equal((await newer).success, true);
  assert.equal(memory.db.telegram.chatId, "3");
});

test("another failed change does not disturb a pending integration save", async (t) => {
  const releases = holdCleanup(t);
  const saved = memory.db.telegram;
  blockSaves(t);

  const pending = clear("2");
  await actions.addCollection();
  releases[0]();
  await pending;

  assert.equal(memory.db.telegram, saved);
});

test("only a failed clear restarts the Telegram bot", async (t) => {
  const init = t.mock.method(telegram, "init", async () => ({ success: true }));
  const cleanup = t.mock.method(telegram, "cleanup", async () => true);
  blockSaves(t);

  // A failed change of settings leaves the running bot alone
  await actions.saveIntegrations();
  assert.equal(cleanup.mock.callCount(), 0);
  assert.equal(init.mock.callCount(), 0);

  await clear("1");
  assert.equal(init.mock.callCount(), 1);
  assert.deepEqual(init.mock.calls[0].arguments, []);
});
