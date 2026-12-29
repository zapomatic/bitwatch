import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import socketIO from "../../server/io/index.js";
import addExtendedKey from "../../server/io/addExtendedKey.js";
import editExtendedKey from "../../server/io/editExtendedKey.js";
import memory from "../../server/lib/memory.js";
import queue from "../../server/lib/queue/index.js";

const root = BIP32Factory(ecc).fromSeed(Buffer.alloc(32, 1));
const key = root.neutered().toBase58();
const otherKey = root.derive(7).neutered().toBase58();
const io = { emit() {} };

const setup = async (context) => {
  const originalDb = memory.db;
  const originalIo = socketIO.io;
  const originalQueue = queue.items;
  memory.db = { ...originalDb, collections: {} };
  socketIO.io = io;
  queue.items = [];
  context.after(() => {
    memory.db = originalDb;
    socketIO.io = originalIo;
    queue.items = originalQueue;
  });
  context.mock.method(memory, "saveDb", () => true);

  const input = (name, derivationPath) => ({
    collectionName: "Wallet",
    name,
    key,
    derivationPath,
    initialAddresses: 3,
    skip: 0,
    monitor: { ...memory.db.monitor },
  });
  const send = (handler, data) => handler({ data, io });
  for (const [name, path] of [["Receive", "m/0"], ["Change", "m/1"]]) {
    assert.deepEqual(await send(addExtendedKey, input(name, path)), {
      success: true,
    });
  }
  const entries = () => memory.db.collections.Wallet.extendedKeys;
  return { input, send, entries };
};

const addressesOf = (entry) => entry.addresses.map((a) => a.address);

test("one key with two paths makes two entries", async (context) => {
  const { entries } = await setup(context);
  const [receive, change] = entries();
  assert.deepEqual([receive.name, change.name], ["Receive", "Change"]);
  assert.equal(new Set([...addressesOf(receive), ...addressesOf(change)]).size, 6);
});

test("duplicate names and key paths are rejected", async (context) => {
  const { input, send, entries } = await setup(context);
  const before = globalThis.structuredClone(entries());

  for (const data of [
    input("Again", "m/0"),
    input("Again", " M/0 "),
    input("Receive", "m/2"),
  ]) {
    assert.ok((await send(addExtendedKey, data)).error);
  }
  for (const data of [
    { ...input("Change", "m/0"), originalName: "Change" },
    { ...input("Receive", "m/1"), originalName: "Change" },
  ]) {
    assert.ok((await send(editExtendedKey, data)).error);
  }
  assert.deepEqual(entries(), before);
});

test("editing one of two entries leaves the other alone", async (context) => {
  const { input, send, entries } = await setup(context);
  const receive = globalThis.structuredClone(entries()[0]);
  const changeAddresses = addressesOf(entries()[1]);

  const renamed = { ...input("Internal", "m/1"), originalName: "Change" };
  assert.deepEqual(await send(editExtendedKey, renamed), { success: true });
  assert.deepEqual(entries()[0], receive);
  assert.equal(entries()[1].name, "Internal");
  assert.equal(entries()[1].originalName, undefined);
  assert.deepEqual(addressesOf(entries()[1]), changeAddresses);

  // A replaced key must replace the watched addresses too
  const rekeyed = {
    ...input("Internal", "m/1"),
    originalName: "Internal",
    key: otherKey,
  };
  assert.deepEqual(await send(editExtendedKey, rekeyed), { success: true });
  assert.deepEqual(entries()[0], receive);
  assert.notDeepEqual(addressesOf(entries()[1]), changeAddresses);
});
