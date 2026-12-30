import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import memory from "../../server/lib/memory.js";
import socketIO from "../../server/io/index.js";
import addAddress from "../../server/io/addAddress.js";

const withIsolatedDb = async (fn) => {
  const originalDb = memory.db;
  const originalSave = memory.saveDb;
  memory.db = { ...originalDb, collections: {}, monitor: {} };
  memory.saveDb = () => true;
  const originalIo = socketIO.io;
  socketIO.io = { emit() {} };
  try {
    await fn();
  } finally {
    memory.db = originalDb;
    memory.saveDb = originalSave;
    socketIO.io = originalIo;
  }
};

const add = (address, collectionName = "Cold") =>
  addAddress({ data: { collectionName, name: "Vault", address }, io: socketIO.io });

const VALID = {
  legacy: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
  p2sh: "3NDkzLxdshUmB7ffNJRb3CvqaqBHrg5ptV",
  segwit: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
  taproot: "bc1pdk2w3uxetlnxz56qpvvyjnt6sjgu5yf96ymxv3yd8zuy92sy2p3shclfhz",
};

test("addAddress rejects a bad checksum and stores nothing", () =>
  withIsolatedDb(async () => {
    const result = await add("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr");
    assert.equal(result.error, "Not a valid Bitcoin address");
    assert.equal(memory.db.collections.Cold, undefined);
  }));

test("addAddress rejects text that is not an address", () =>
  withIsolatedDb(async () => {
    const result = await add("bc1qnotarealaddress");
    assert.equal(result.error, "Not a valid Bitcoin address");
    assert.equal(memory.db.collections.Cold, undefined);
  }));

test("addAddress rejects testnet addresses, since Bitwatch watches mainnet", () =>
  withIsolatedDb(async () => {
    const result = await add("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx");
    assert.equal(result.error, "Not a valid Bitcoin address");
    assert.equal(memory.db.collections.Cold, undefined);
  }));

test("addAddress accepts legacy, P2SH, SegWit and Taproot addresses", () =>
  withIsolatedDb(async () => {
    for (const [type, address] of Object.entries(VALID)) {
      const result = await add(address);
      assert.equal(result.error, undefined, type);
    }
    assert.deepEqual(
      memory.db.collections.Cold.addresses.map((a) => a.address),
      Object.values(VALID)
    );
  }));

test("addAddress trims surrounding whitespace before validating and storing", () =>
  withIsolatedDb(async () => {
    const result = await add(`  ${VALID.segwit}\t`);
    assert.equal(result.error, undefined);
    assert.equal(memory.db.collections.Cold.addresses[0].address, VALID.segwit);

    const duplicate = await add(` ${VALID.segwit} `);
    assert.equal(duplicate.error, "Address already exists in this collection");
    assert.equal(memory.db.collections.Cold.addresses.length, 1);
  }));

test("addAddress leaves existing stored addresses untouched when rejecting", () =>
  withIsolatedDb(async () => {
    await add(VALID.legacy);
    const before = JSON.stringify(memory.db.collections.Cold.addresses);
    const result = await add("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb");
    assert.equal(result.error, "Not a valid Bitcoin address");
    assert.equal(JSON.stringify(memory.db.collections.Cold.addresses), before);
  }));

test("addAddress stores an uppercase Bech32 address in lowercase", () =>
  withIsolatedDb(async () => {
    for (const address of [VALID.segwit, VALID.taproot]) {
      const result = await add(address.toUpperCase());
      assert.equal(result.error, undefined);
    }
    assert.deepEqual(
      memory.db.collections.Cold.addresses.map((a) => a.address),
      [VALID.segwit, VALID.taproot]
    );
  }));

test("addAddress treats both cases of a Bech32 address as duplicates", () =>
  withIsolatedDb(async () => {
    const duplicate = "Address already exists in this collection";
    await add(VALID.segwit);
    assert.equal((await add(VALID.segwit.toUpperCase())).error, duplicate);

    // Saved in uppercase by an earlier version
    memory.db.collections.Cold.addresses[0].address = VALID.segwit.toUpperCase();
    assert.equal((await add(VALID.segwit)).error, duplicate);
    assert.equal(memory.db.collections.Cold.addresses.length, 1);
  }));
