import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import bs58check from "bs58check";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-privkey-"));
process.env.DATA_DIR = dataDir; // must be set before memory.js loads
const { default: memory } = await import("../../server/lib/memory.js");
const { default: socketIO } = await import("../../server/io/index.js");
const { default: handlers } = await import("../../server/io/handlers.js");
const { hasPrivateKey, PRIVATE_KEY_ERROR } = await import(
  "../../server/lib/extendedKeyUtils.js"
);
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

// BIP32 test vector 1 (published in BIP32). Its public key is the xpub below.
const XPRV =
  "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
const XPUB =
  "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";
const FINGERPRINT = "3442193e";

// Same key data with another SLIP-132 version prefix: yprv and zprv
const withVersion = (key, version) => {
  const payload = bs58check.decode(key).slice(4);
  return bs58check.encode(Buffer.concat([Buffer.from(version, "hex"), payload]));
};
const YPRV = withVersion(XPRV, "049d7878");
const ZPRV = withVersion(XPRV, "04b2430c");

// Swaps in an in-memory db and a fake save so the handlers never touch db.json.
// Records every console line so a test can assert the key was never logged.
const withDb = async (collections, fn) => {
  const originalDb = memory.db;
  const originalSave = memory.saveDb;
  const originalIo = socketIO.io;
  const originalLog = console.log;
  const originalError = console.error;
  const output = [];
  const saves = [];
  const emits = [];
  memory.db = { collections, monitor: { chain_in: "alert" } };
  memory.saveDb = () => {
    saves.push(true);
    return true;
  };
  socketIO.io = { emit: (...args) => emits.push(args) };
  console.log = (...args) => output.push(args.join(" "));
  console.error = (...args) => output.push(args.join(" "));
  try {
    return await fn({ output, saves, emits });
  } finally {
    memory.db = originalDb;
    memory.saveDb = originalSave;
    socketIO.io = originalIo;
    console.log = originalLog;
    console.error = originalError;
  }
};

const emptyCollection = () => ({ addresses: [], extendedKeys: [], descriptors: [] });

// The stored database must be unchanged after a refusal
const snapshot = (collections) => JSON.stringify(collections);

// Every public key and descriptor in the shared test data
const collectStrings = (value, out = []) => {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") {
    Object.values(value).forEach((child) => collectStrings(child, out));
  }
  return out;
};

test("hasPrivateKey flags extended private keys of every SLIP-132 prefix", () => {
  assert.equal(hasPrivateKey(XPRV), true);
  assert.equal(hasPrivateKey(YPRV), true);
  assert.equal(hasPrivateKey(ZPRV), true);
});

test("hasPrivateKey flags a private key with an origin prefix and inside a descriptor", () => {
  assert.equal(hasPrivateKey(`[${FINGERPRINT}/84h/0h/0h]${XPRV}`), true);
  assert.equal(hasPrivateKey(`[${FINGERPRINT}/84h/0h/0h]${XPRV}/0/*`), true);
  assert.equal(hasPrivateKey(`wpkh([${FINGERPRINT}/84h/0h/0h]${XPRV}/0/*)`), true);
  assert.equal(hasPrivateKey(`sh(wpkh(${XPRV}/0/*))`), true);
  assert.equal(hasPrivateKey(`wsh(multi(2,${XPRV}/0/*,${XPUB}/0/*))`), true);
});

test("hasPrivateKey accepts public keys and descriptors", () => {
  assert.equal(hasPrivateKey(XPUB), false);
  assert.equal(hasPrivateKey(`[${FINGERPRINT}/84h/0h/0h]${XPUB}/0/*`), false);
  assert.equal(hasPrivateKey(`wpkh(${XPUB}/0/*)`), false);
  assert.equal(hasPrivateKey(`wsh(multi(2,${XPUB}/0/*,${XPUB}/1/*))`), false);
  assert.equal(hasPrivateKey(undefined), false);
  assert.equal(hasPrivateKey(""), false);
});

test("hasPrivateKey does not match a prefix inside a public key", () => {
  // A letter run that spells "prv" in the middle of a base58 key is not a key prefix
  const midKey = `xpub${"1".repeat(10)}aprv${"2".repeat(30)}`;
  assert.equal(hasPrivateKey(midKey), false);
});

test("every public key and descriptor in test-data/keys.json is accepted", () => {
  const data = JSON.parse(
    fs.readFileSync(
      new URL("../../test-data/keys.json", import.meta.url),
      "utf8"
    )
  );
  const strings = collectStrings(data);
  assert.ok(strings.some((value) => value.startsWith("xpub")));
  for (const value of strings) {
    assert.equal(hasPrivateKey(value), false, `refused public value ${value.slice(0, 20)}`);
  }
});

test("addExtendedKey refuses a private key before storing or logging it", async () => {
  const collections = { Cold: emptyCollection() };
  const before = snapshot(collections);
  await withDb(collections, async ({ output, saves, emits }) => {
    const result = await handlers().addExtendedKey({
      data: {
        collectionName: "Cold",
        name: "Vault",
        key: XPRV,
        derivationPath: "m/0",
        initialAddresses: 2,
        monitor: { chain_in: "alert", chain_out: "alert", mempool_in: "alert", mempool_out: "alert" },
      },
      io: socketIO.io,
    });
    assert.equal(result.error, PRIVATE_KEY_ERROR);
    assert.equal(snapshot(collections), before);
    assert.equal(saves.length, 0);
    assert.equal(emits.length, 0);
    assert.ok(!output.join("\n").includes(XPRV.slice(0, 20)));
  });
});

test("editExtendedKey refuses a private key and leaves the entry unchanged", async () => {
  const existing = {
    name: "Vault",
    key: XPUB,
    derivationPath: "m/0",
    addresses: [],
    initialAddresses: 1,
  };
  const collections = {
    Cold: { ...emptyCollection(), extendedKeys: [existing] },
  };
  const before = snapshot(collections);
  await withDb(collections, async ({ output, saves }) => {
    const result = await handlers().editExtendedKey({
      data: {
        originalName: "Vault",
        collectionName: "Cold",
        name: "Vault",
        key: YPRV,
        derivationPath: "m/0",
      },
      io: socketIO.io,
    });
    assert.equal(result.error, PRIVATE_KEY_ERROR);
    assert.equal(snapshot(collections), before);
    assert.equal(saves.length, 0);
    assert.ok(!output.join("\n").includes(YPRV.slice(0, 20)));
  });
});

test("addDescriptor refuses a descriptor that holds a private key", async () => {
  const collections = { Cold: emptyCollection() };
  const descriptor = `wpkh([${FINGERPRINT}/84h/0h/0h]${XPRV}/0/*)`;
  await withDb(collections, async ({ output, saves, emits }) => {
    const result = await handlers().addDescriptor({
      data: { collectionName: "Cold", name: "Desc", descriptor },
      io: socketIO.io,
    });
    assert.equal(result.error, PRIVATE_KEY_ERROR);
    assert.equal(collections.Cold.descriptors.length, 0);
    assert.equal(saves.length, 0);
    assert.equal(emits.length, 0);
    assert.ok(!output.join("\n").includes(XPRV.slice(0, 20)));
  });
});

test("editDescriptor refuses a private key and leaves the descriptor unchanged", async () => {
  const descriptor = `wpkh(${XPUB}/0/*)`;
  const collections = {
    Cold: {
      ...emptyCollection(),
      descriptors: [{ name: "Desc", descriptor, addresses: [] }],
    },
  };
  const before = snapshot(collections);
  await withDb(collections, async ({ saves }) => {
    const result = await handlers().editDescriptor({
      data: {
        collectionName: "Cold",
        name: "Desc",
        descriptor: `wpkh(${ZPRV}/0/*)`,
      },
      io: socketIO.io,
    });
    assert.equal(result.error, PRIVATE_KEY_ERROR);
    assert.equal(snapshot(collections), before);
    assert.equal(saves.length, 0);
  });
});

test("addCollection refuses a payload that carries a private key", async () => {
  const collections = {};
  await withDb(collections, async ({ output, saves }) => {
    const result = await handlers().addCollection({
      data: {
        collectionName: "Cold",
        extendedKeys: [{ name: "Vault", key: XPRV }],
      },
      io: socketIO.io,
    });
    assert.equal(result.error, PRIVATE_KEY_ERROR);
    assert.equal(collections.Cold, undefined);
    assert.equal(saves.length, 0);
    assert.ok(!output.join("\n").includes(XPRV.slice(0, 20)));
  });
});

test("importCollections refuses a file with a private extended key and keeps the existing collections", async () => {
  const existing = { Hot: emptyCollection() };
  const collections = { ...existing };
  const before = snapshot(collections);
  const importData = {
    Cold: {
      addresses: [],
      extendedKeys: [
        {
          name: "Vault",
          key: XPUB,
          derivationPath: "m/0",
          addresses: [],
        },
        {
          name: "Leaked",
          key: ZPRV,
          derivationPath: "m/0",
          addresses: [],
        },
      ],
      descriptors: [],
    },
  };
  await withDb(collections, async ({ output, saves }) => {
    const result = await handlers().importCollections({
      data: { collections: importData },
      io: socketIO.io,
    });
    assert.match(result.error, /private key/);
    assert.match(result.error, /"Leaked"/);
    assert.equal(snapshot(memory.db.collections), before);
    assert.equal(saves.length, 0);
    assert.ok(!output.join("\n").includes(ZPRV.slice(0, 20)));
  });
});

test("importCollections refuses a descriptor that holds a private key", async () => {
  const collections = { Hot: emptyCollection() };
  const before = snapshot(collections);
  const importData = {
    Cold: {
      addresses: [],
      extendedKeys: [],
      descriptors: [
        {
          name: "Multisig",
          descriptor: `wsh(multi(1,${XPUB}/0/*,${XPRV}/0/*))`,
          addresses: [],
        },
      ],
    },
  };
  await withDb(collections, async ({ saves }) => {
    const result = await handlers().importCollections({
      data: { collections: importData },
      io: socketIO.io,
    });
    assert.match(result.error, /"Multisig"/);
    assert.equal(snapshot(memory.db.collections), before);
    assert.equal(saves.length, 0);
  });
});
