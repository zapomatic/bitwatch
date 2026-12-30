import "./setup-data-dir.js";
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

test("whitespace around an entry is trimmed and does not hide a duplicate", async (context) => {
  const { input, send, entries } = await setup(context);
  const padded = {
    ...input(" Padded\n", "\tm/2 "),
    key: `  ${otherKey}\n`,
  };
  assert.deepEqual(await send(addExtendedKey, padded), { success: true });
  const added = entries()[2];
  assert.deepEqual(
    [added.name, added.key, added.derivationPath, added.addresses[0].name],
    ["Padded", otherKey, "m/2", "Padded 0"]
  );
  assert.equal(queue.items.filter((i) => i.extendedKeyName === "Padded").length, 3);

  const edited = {
    ...input(" Moved ", " m/3\n"),
    key: `\n${otherKey} `,
    originalName: "Padded",
  };
  assert.deepEqual(await send(editExtendedKey, edited), { success: true });
  const moved = entries()[2];
  assert.deepEqual(
    [moved.name, moved.key, moved.derivationPath],
    ["Moved", otherKey, "m/3"]
  );

  const before = globalThis.structuredClone(entries());
  for (const data of [
    input(" Receive ", "m/4"),
    { ...input("Again", "m/0"), key: ` ${key}\n` },
  ]) {
    assert.match((await send(addExtendedKey, data)).error, /already/);
    assert.match(
      (await send(editExtendedKey, { ...data, originalName: "Moved" })).error,
      /already/
    );
  }
  for (const field of ["name", "key", "derivationPath"]) {
    const blank = { ...input("Blank", "m/5"), [field]: " \n " };
    assert.match((await send(addExtendedKey, blank)).error, /Missing required/);
  }
  assert.deepEqual(entries(), before);

  // Records saved untrimmed by earlier versions still count as duplicates
  entries()[0].name = "Receive ";
  entries()[0].key = `${key}\n`;
  for (const data of [input("Receive", "m/4"), input("Again", "m/0")]) {
    assert.match((await send(addExtendedKey, data)).error, /already/);
  }
});
