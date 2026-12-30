import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import addDescriptor from "../../server/io/addDescriptor.js";
import socketIO from "../../server/io/index.js";
import { deriveAddress } from "../../server/lib/descriptors.js";
import memory from "../../server/lib/memory.js";
import queue from "../../server/lib/queue/index.js";

const root = BIP32Factory(ecc).fromSeed(Buffer.alloc(32, 9));
const XPUB = root.derivePath("m/84'/0'/0'").neutered().toBase58();
const RECEIVE = `wpkh(${XPUB}/0/*)`;
const CHANGE = `wpkh(${XPUB}/1/*)`;

const io = { emit() {} };
const setup = (t, descriptors = []) => {
  const original = { db: memory.db, io: socketIO.io, queue: { ...queue } };
  t.after(() => {
    memory.db = original.db;
    socketIO.io = original.io;
    Object.assign(queue, original.queue);
  });
  t.mock.method(memory, "saveDb", () => true);
  memory.db = {
    ...original.db,
    collections: { Wallet: { addresses: [], descriptors } },
  };
  socketIO.io = io;
  queue.items = [];
};

const request = (fields) => ({
  collectionName: "Wallet",
  name: "Receive",
  descriptor: RECEIVE,
  initialAddresses: 1,
  skip: 0,
  gapLimit: 1,
  monitor: { ...memory.db.monitor },
  ...fields,
});

const stored = (fields) => ({
  name: "Receive",
  descriptor: RECEIVE,
  addresses: [],
  ...fields,
});

test("a repeated name is reported as a name collision", async (t) => {
  setup(t, [stored({})]);
  const result = await addDescriptor({
    data: request({ name: "Receive", descriptor: CHANGE }),
    io,
  });
  assert.deepEqual(result, { error: "A descriptor with this name already exists" });
});

test("a repeated descriptor string is reported as a descriptor collision", async (t) => {
  setup(t, [stored({ name: "Other" })]);
  const result = await addDescriptor({
    data: request({ name: "Second", descriptor: RECEIVE }),
    io,
  });
  assert.deepEqual(result, {
    error: "This descriptor already exists in this collection",
  });
});

test("names and descriptor strings are compared after trimming stored values", async (t) => {
  setup(t, [stored({ name: " Receive ", descriptor: ` ${RECEIVE} ` })]);
  assert.match(
    (await addDescriptor({ data: request({ name: "Receive" }), io })).error,
    /^A descriptor with this name already exists$/
  );
  assert.match(
    (await addDescriptor({ data: request({ name: "Second" }), io })).error,
    /^This descriptor already exists in this collection$/
  );
});

test("two branches of one xpub are accepted as separate descriptors", async (t) => {
  setup(t, [stored({})]);
  const result = await addDescriptor({
    data: request({ name: "Change", descriptor: CHANGE }),
    io,
  });
  assert.deepEqual(result, { success: true });
  assert.deepEqual(
    memory.db.collections.Wallet.descriptors.map((d) => d.name),
    ["Receive", "Change"]
  );
});

test("a segment that is neither a number nor a hardened marker is an invalid step", () => {
  for (const descriptor of [`wpkh(${XPUB}/0//*)`, `wpkh(${XPUB}/abc/*)`]) {
    assert.throws(
      () => deriveAddress(descriptor, 0),
      (error) =>
        error.message.startsWith("Invalid derivation step") &&
        error.message.includes("Use non-negative numbers and *, for example /0/*"),
      descriptor
    );
  }
});

test("hardened segments keep the hardened-step message", () => {
  for (const seg of ["0'", "0h", "*'"]) {
    assert.throws(
      () => deriveAddress(`wpkh(${XPUB}/${seg}/*)`, 0),
      new RegExp(`Hardened step "${seg.replace(/[*']/g, "\\$&")}" cannot follow`),
      seg
    );
  }
});
