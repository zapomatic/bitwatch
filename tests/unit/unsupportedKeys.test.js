import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import bs58check from "bs58check";
import * as ecc from "tiny-secp256k1";
import addDescriptor from "../../server/io/addDescriptor.js";
import addExtendedKey from "../../server/io/addExtendedKey.js";
import editDescriptor from "../../server/io/editDescriptor.js";
import editExtendedKey from "../../server/io/editExtendedKey.js";
import socketIO from "../../server/io/index.js";
import { deriveExtendedKeyAddresses } from "../../server/lib/deriveExtendedKeyAddresses.js";
import { deriveAddress } from "../../server/lib/descriptors.js";
import { PRIVATE_KEY_ERROR } from "../../server/lib/extendedKeyUtils.js";
import memory from "../../server/lib/memory.js";
import enqueue from "../../server/lib/queue/enqueue.js";
import queue from "../../server/lib/queue/index.js";
import runQueue from "../../server/lib/queue/run.js";
import telegram from "../../server/lib/telegram.js";

const roots = [1, 2].map((byte) =>
  BIP32Factory(ecc).fromSeed(Buffer.alloc(32, byte))
);
const [XPUB, OTHER] = roots.map((root) => root.neutered().toBase58());
const XPRV = roots[0].toBase58();
// The same key under another SLIP-132 prefix
const as = (version, key = XPUB) =>
  bs58check.encode(
    Buffer.concat([
      Buffer.from(version, "hex"),
      Buffer.from(bs58check.decode(key)).subarray(4),
    ])
  );
const YPUB = as("0295b43f");
const ZPUB = as("02aa7ed3");
const VPUB = as("045f1cf6");
const TPUB = as("043587cf");

const COSIGNER = /one cosigner's key from a multisig wallet/;
const TESTNET = /Testnet keys are not supported/;
const SINGLE_WSH = /wsh\(\) needs a multisig script/;
const TOO_MANY_KEYS = /at most 16 keys/;

const refusedKeys = [
  [YPUB, /^Ypub/, COSIGNER],
  [ZPUB, /^Zpub/, COSIGNER],
  [VPUB, /^vpub/, TESTNET],
  [TPUB, /^tpub/, TESTNET],
];
const refusedDescriptors = [
  [`wsh(${ZPUB}/0/*)`, COSIGNER],
  [`sh(wsh([d34db33f/48h/0h/0h/1h]${YPUB}/0/*))`, COSIGNER],
  [`wpkh(${ZPUB}/0/*)`, COSIGNER],
  [`tr(${VPUB}/0/*)`, TESTNET],
  [`wsh(multi(1,${XPUB}/0/*,${VPUB}/0/*))`, TESTNET],
  [`wsh(${XPUB}/0/*)`, SINGLE_WSH],
  [`sh(wsh(${XPUB}/0/*))`, SINGLE_WSH],
  [`wsh(multi(2,${Array(17).fill(`${XPUB}/0/*`)}))`, TOO_MANY_KEYS],
];

const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const io = { emit() {} };

const setup = (t, collections = {}) => {
  const original = { db: memory.db, io: socketIO.io, queue: { ...queue } };
  const apiState = memory.state.apiState;
  t.after(() => {
    memory.db = original.db;
    memory.state.apiState = apiState;
    socketIO.io = original.io;
    Object.assign(queue, original.queue);
  });
  t.mock.method(memory, "saveDb", () => true);
  memory.db = { ...original.db, collections };
  socketIO.io = io;
  queue.items = [];
};

// A balance API that gives every address the same chain_stats. Returns the paths
// that are requested from it.
const startApi = async (t, chain_stats) => {
  const paths = [];
  const server = http.createServer(({ url }, response) => {
    paths.push(url);
    response.end(JSON.stringify({ chain_stats }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  memory.db.api = `http://127.0.0.1:${server.address().port}`;
  memory.db.apiDelay = 1;
  queue.lastProcessedTime = 0;
  memory.state.apiState = "GOOD";
  return paths;
};

const common = {
  collectionName: "Wallet",
  name: "Entry",
  initialAddresses: 2,
  skip: 0,
  monitor: { ...memory.db.monitor },
};
const saved = (fields) => ({
  ...common,
  gapLimit: 2,
  addresses: [
    { address: `saved-${fields.name}`, name: "0", index: 0, expect: { ...zero }, actual: null },
  ],
  ...fields,
});

test("refuses cosigner and testnet keys as extended keys", async (t) => {
  setup(t);
  for (const [key, prefix, message] of refusedKeys) {
    assert.match(key, prefix);
    const data = { ...common, key, derivationPath: "m/0" };
    assert.match((await addExtendedKey({ data, io })).error, message);
  }
  assert.deepEqual(memory.db.collections, {});
});

test("refuses descriptors whose keys give addresses no wallet uses", async (t) => {
  setup(t);
  for (const [descriptor, message] of refusedDescriptors) {
    const data = { ...common, descriptor };
    assert.match((await addDescriptor({ data, io })).error, message, descriptor);
  }
  assert.deepEqual(memory.db.collections, {});
});

test("cosigner keys still work inside multisig descriptors", () => {
  for (const [open, close] of [["wsh(", "))"], ["sh(wsh(", ")))"]]) {
    for (const multi of ["multi", "sortedmulti"]) {
      const address = (first, second) =>
        deriveAddress(
          `${open}${multi}(2,${first}/0/*,${second}/0/*${close}`,
          3
        ).address;
      assert.equal(
        address(YPUB, as("02aa7ed3", OTHER)),
        address(XPUB, OTHER)
      );
    }
  }
});

test("a saved entry can be renamed but not moved to an unsupported key", async (t) => {
  const collection = {
    addresses: [],
    extendedKeys: [saved({ key: ZPUB, derivationPath: "m/0" })],
    descriptors: [saved({ descriptor: `wsh(${ZPUB}/0/*)` })],
  };
  setup(t, { Wallet: collection });
  const { extendedKeys, descriptors } = collection;

  const edit = { ...common, name: "Renamed", originalName: "Entry" };
  const key = { ...edit, key: ZPUB };
  assert.deepEqual(await editExtendedKey({ data: key, io }), { success: true });
  const descriptor = { ...edit, descriptor: `wsh(${ZPUB}/0/*)` };
  assert.deepEqual(await editDescriptor({ data: descriptor, io }), {
    success: true,
  });
  assert.equal(extendedKeys[0].name, "Renamed");
  assert.equal(descriptors[0].name, "Renamed");

  const again = { ...common, name: "Renamed" };
  assert.match(
    (await editExtendedKey({ data: { ...again, key: YPUB }, io })).error,
    COSIGNER
  );
  const single = { ...again, originalName: "Renamed", descriptor: `wsh(${XPUB}/0/*)` };
  assert.match((await editDescriptor({ data: single, io })).error, SINGLE_WSH);
  assert.equal(extendedKeys[0].key, ZPUB);
  assert.equal(descriptors[0].descriptor, `wsh(${ZPUB}/0/*)`);
});

test("saved entries show the reason and are not looked up", async (t) => {
  const multisig = `wsh(multi(2,${ZPUB}/0/*,${XPUB}/0/*))`;
  const collection = {
    addresses: [],
    extendedKeys: [
      saved({ name: "cosigner", key: ZPUB, derivationPath: "m/0" }),
      saved({ name: "testnet", key: VPUB, derivationPath: "m/0" }),
      saved({ name: "xpub", key: XPUB, derivationPath: "m/0" }),
    ],
    descriptors: [
      saved({ name: "single", descriptor: `wsh(${XPUB}/0/*)` }),
      saved({ name: "multisig", descriptor: multisig }),
    ],
  };
  setup(t, { Wallet: collection });
  const paths = await startApi(t, { funded_txo_sum: 0 });
  memory.db.apiParallelLimit = 3;

  // The last update after each batch must no longer show the entries as queued
  let queued;
  socketIO.io = {
    emit: (_event, { collections }) => {
      const { extendedKeys, descriptors } = collections.Wallet;
      queued = [...extendedKeys, ...descriptors]
        .filter((item) => item.addresses[0].queued)
        .map((item) => item.name);
    },
  };
  enqueue({ collectionName: "Wallet" });
  await runQueue();
  assert.deepEqual(queued, ["single", "multisig"]);
  queue.lastProcessedTime = 0;
  await runQueue();
  assert.deepEqual(queued, []);

  const [cosigner, testnet, xpub] = collection.extendedKeys;
  const [single, multi] = collection.descriptors;
  for (const [item, message] of [
    [cosigner, COSIGNER],
    [testnet, TESTNET],
    [single, SINGLE_WSH],
  ]) {
    const [address] = item.addresses;
    assert.equal(address.error, true, item.name);
    assert.match(address.errorMessage, message);
    assert.equal(address.actual, null);
    assert.deepEqual(address.expect, zero);
  }
  for (const item of [xpub, multi]) {
    assert.equal(item.addresses[0].error, false, item.name);
    assert.equal(item.addresses[0].actual.chain_in, 0);
  }
  assert.deepEqual(paths, [
    "/api/address/saved-xpub",
    "/api/address/saved-multisig",
  ]);
  assert.equal(memory.state.apiState, "GOOD");
});

test("a saved private key keeps its alerts and asks for the public key", async (t) => {
  const [{ address }] = deriveExtendedKeyAddresses({ key: XPUB, count: 1 });
  const alerting = (fields) => {
    const item = saved({ ...fields, initialAddresses: 1 });
    item.monitor = { ...item.monitor, chain_in: "alert" };
    Object.assign(item.addresses[0], { address, monitor: item.monitor });
    return item;
  };
  const collection = {
    addresses: [],
    extendedKeys: [alerting({ name: "key", key: XPRV, derivationPath: "m/0" })],
    descriptors: [
      alerting({ name: "descriptor", descriptor: `pkh(${XPRV}/0/*)` }),
    ],
  };
  setup(t, { Wallet: collection });
  const paths = await startApi(t, { funded_txo_sum: 5 });
  memory.db.apiParallelLimit = 2;
  const alerts = [];
  t.mock.method(telegram, "notifyBalanceChange", (...args) => alerts.push(args));

  enqueue({ collectionName: "Wallet" });
  await runQueue();

  assert.deepEqual(paths, Array(2).fill(`/api/address/${address}`));
  assert.equal(alerts.length, 2);
  for (const item of [collection.extendedKeys[0], collection.descriptors[0]]) {
    // The gap limit asks for more addresses, which need the public key
    assert.equal(item.addresses.length, 1, item.name);
    const [record] = item.addresses;
    assert.equal(record.actual.chain_in, 5);
    assert.equal(record.error, true);
    assert.equal(record.errorMessage, PRIVATE_KEY_ERROR);
  }

  // Replacing it with the public key keeps what is known about the address
  collection.extendedKeys[0].addresses[0].expect.chain_in = 5;
  const data = {
    ...common,
    name: "key",
    originalName: "key",
    key: XPUB,
    derivationPath: "m/0",
  };
  assert.deepEqual(await editExtendedKey({ data, io }), { success: true });
  const { key, addresses } = collection.extendedKeys[0];
  assert.equal(key, XPUB);
  assert.equal(addresses.length, 2);
  assert.equal(addresses[0].address, address);
  assert.equal(addresses[0].expect.chain_in, 5);
});
