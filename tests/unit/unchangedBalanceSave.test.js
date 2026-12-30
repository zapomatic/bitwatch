import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-unchanged-"));
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
process.env.DATA_DIR = dataDir;

const { default: memory } = await import("../../server/lib/memory.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: handleBalanceUpdate } = await import(
  "../../server/lib/handleBalanceUpdate.js"
);
const { deriveAddresses } = await import("../../server/lib/descriptors.js");

const bip32 = BIP32Factory(ecc);
const xpub = bip32.fromSeed(Buffer.alloc(32, 7)).neutered().toBase58();
const descriptor = `wpkh(${xpub}/0/*)`;
const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const address = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const realSaveDb = memory.saveDb;

const settled = () => ({
  expect: { ...zero },
  alerted: { chain_in: false, chain_out: false, mempool_in: false, mempool_out: false },
});
const record = (extra = {}) => ({
  address,
  name: "Vault",
  monitor: {},
  ...settled(),
  ...extra,
});

const check = (actual = {}, location = {}) =>
  handleBalanceUpdate({
    address,
    balance: { actual: { ...zero, ...actual } },
    collectionName: "Cold",
    ...location,
  });

// Each test starts from a database with one settled address and a counted saveDb.
const setup = (t, { delivered = true, addresses } = {}) => {
  memory.db = {
    telegram: { token: "123:fake", chatId: "1" },
    monitor: {},
    collections: { Cold: { addresses: addresses || [record()] } },
  };
  const notify = t.mock.method(telegram, "notifyBalanceChange", async () => delivered);
  const save = t.mock.method(memory, "saveDb");
  return { notify, save };
};

test("unchanged balance checks do not save", async (t) => {
  const { save } = setup(t);

  for (let i = 0; i < 5; i++) {
    assert.deepEqual(await check(), { success: true });
  }
  assert.equal(save.mock.callCount(), 0);
});

test("a tx_count-only change does not save", async (t) => {
  const { save } = setup(t);

  assert.deepEqual(await check({ tx_count: 1 }), { success: true });
  assert.deepEqual(await check({ tx_count: 2 }), { success: true });
  assert.equal(save.mock.callCount(), 0);
});

test("an undelivered alert is retried without saving until it is delivered", async (t) => {
  const { notify, save } = setup(t, { delivered: false });

  await check({ chain_in: 1000 });
  await check({ chain_in: 1000 });
  assert.equal(notify.mock.callCount(), 2);
  assert.equal(save.mock.callCount(), 0);

  notify.mock.mockImplementation(async () => true);
  await check({ chain_in: 1000 });
  await check({ chain_in: 1000 });
  assert.equal(notify.mock.callCount(), 3);
  assert.equal(save.mock.callCount(), 1);
});

test("first-time expect and alerted hydration saves", async (t) => {
  const { save } = setup(t, {
    addresses: [{ address, name: "Vault", monitor: {} }],
  });

  assert.deepEqual(await check(), { success: true });
  assert.equal(save.mock.callCount(), 1);
  assert.deepEqual(memory.db.collections.Cold.addresses[0].expect, zero);

  await check();
  assert.equal(save.mock.callCount(), 1);
});

test("an auto-accepted balance saves", async (t) => {
  const { save } = setup(t, {
    addresses: [record({ monitor: { chain_in: "auto-accept" } })],
  });

  assert.deepEqual(await check({ chain_in: 1000 }), { success: true });
  assert.equal(save.mock.callCount(), 1);
  assert.equal(memory.db.collections.Cold.addresses[0].expect.chain_in, 1000);

  await check({ chain_in: 1000 });
  assert.equal(save.mock.callCount(), 1);
});

test("a delivered alert saves", async (t) => {
  const { save } = setup(t);

  assert.deepEqual(await check({ chain_in: 1000 }), { success: true });
  assert.equal(save.mock.callCount(), 1);
  assert.equal(memory.db.collections.Cold.addresses[0].alerted.chain_in, 1000);

  await check({ chain_in: 1000 });
  assert.equal(save.mock.callCount(), 1);
});

test("alerted reset to false when the balance returns to expected saves", async (t) => {
  const { save } = setup(t, {
    addresses: [
      record({
        alerted: { chain_in: 1000, chain_out: false, mempool_in: false, mempool_out: false },
      }),
    ],
  });

  assert.deepEqual(await check({ chain_in: 0 }), { success: true });
  assert.equal(save.mock.callCount(), 1);
  assert.equal(memory.db.collections.Cold.addresses[0].alerted.chain_in, false);

  await check({ chain_in: 0 });
  assert.equal(save.mock.callCount(), 1);
});

test("gap-limit derived addresses save even when no alert is sent", async (t) => {
  const first = deriveAddresses(descriptor, 0, 1).data[0].address;
  const { notify, save } = setup(t, { delivered: false });
  notify.mock.mockImplementation(async () => false);
  memory.db.collections.Cold.descriptors = [
    {
      name: "Savings",
      descriptor,
      gapLimit: 2,
      addresses: [
        record({ address: first, name: "Savings 0", index: 0 }),
      ],
    },
  ];

  const location = { address: first, descriptorName: "Savings" };
  assert.deepEqual(await check({ chain_in: 1000 }, location), { success: true });
  assert.equal(save.mock.callCount(), 1);
  assert.equal(memory.db.collections.Cold.descriptors[0].addresses.length, 3);

  await check({ chain_in: 1000 }, location);
  assert.equal(save.mock.callCount(), 1);
});

test("a failed save is retried by the next check that changed nothing", async (t) => {
  const { save } = setup(t, {
    addresses: [record({ monitor: { chain_in: "auto-accept" } })],
  });
  let failNext = true;
  save.mock.mockImplementation(() => {
    if (failNext) {
      failNext = false;
      return false;
    }
    return realSaveDb();
  });

  assert.deepEqual(await check({ chain_in: 1000 }), {
    error: "Failed to save balance update",
  });
  assert.deepEqual(await check({ chain_in: 1000 }), { success: true });
  assert.deepEqual(await check({ chain_in: 1000 }), { success: true });
  assert.equal(save.mock.callCount(), 2);
});

test("a delivered alert whose save failed is saved by the next check", async (t) => {
  const { notify, save } = setup(t);
  let failNext = true;
  save.mock.mockImplementation(() => {
    if (failNext) {
      failNext = false;
      return false;
    }
    return realSaveDb();
  });

  assert.deepEqual(await check({ chain_in: 1000 }), {
    error: "Failed to save balance update",
  });
  assert.deepEqual(await check({ chain_in: 1000 }), { success: true });
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 2);
  assert.equal(memory.db.collections.Cold.addresses[0].alerted.chain_in, 1000);
});

test("a check during an in-flight alert does not save, and the first one still does", async (t) => {
  const { notify, save } = setup(t);
  let finish;
  notify.mock.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(true);
      })
  );

  const first = check({ chain_in: 1000 });
  const second = check({ chain_in: 1000 });
  assert.deepEqual(await second, { success: true });
  assert.equal(save.mock.callCount(), 0);

  finish();
  assert.deepEqual(await first, { success: true });
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(memory.loadDb().collections.Cold.addresses[0].alerted.chain_in, 1000);
});

test("a check that changes expect during an in-flight alert saves it", async (t) => {
  const { notify, save } = setup(t, {
    addresses: [record({ monitor: { chain_out: "auto-accept" } })],
  });
  let finish;
  notify.mock.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(true);
      })
  );

  const first = check({ chain_in: 1000 });
  assert.deepEqual(await check({ chain_in: 1000, chain_out: 500 }), {
    success: true,
  });
  assert.equal(save.mock.callCount(), 1);

  finish();
  assert.deepEqual(await first, { success: true });
  assert.equal(save.mock.callCount(), 2);

  const saved = memory.loadDb().collections.Cold.addresses[0];
  assert.equal(saved.expect.chain_out, 500);
  assert.equal(saved.alerted.chain_in, 1000);
});

test("an unknown address returns an error without saving", async (t) => {
  const { save } = setup(t);

  assert.deepEqual(
    await handleBalanceUpdate({
      address: "bc1qunknown",
      balance: { actual: zero },
      collectionName: "Cold",
    }),
    { error: "Address not found" }
  );
  assert.equal(save.mock.callCount(), 0);
});
