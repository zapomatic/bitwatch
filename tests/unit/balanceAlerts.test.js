import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, mock, test } from "node:test";
import TelegramClient from "../../server/lib/telegramClient.js";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-alerts-"));
process.env.DATA_DIR = dataDir;

const { default: memory } = await import("../../server/lib/memory.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: handleBalanceUpdate } = await import(
  "../../server/lib/handleBalanceUpdate.js"
);
const { default: socketIO } = await import("../../server/io/index.js");
const { default: saveExpected } = await import(
  "../../server/io/saveExpected.js"
);
const { acceptChanges, getAddressMessage } = await import(
  "../../server/lib/telegramActions.js"
);

const nodeEnv = process.env.NODE_ENV;
const address = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const derivedAddress = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";
const descriptorAddress = "bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3";
const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const record = () => ({ address, name: "Vault", expect: { ...zero } });
let alerts;
let send;

const check = (actual, location = {}) =>
  handleBalanceUpdate({
    address,
    balance: { actual: { ...zero, ...actual } },
    collectionName: "Cold",
    ...location,
  });

const accept = (actual) =>
  saveExpected({
    data: { collectionName: "Cold", address, actual: { ...zero, ...actual } },
    io: { emit() {} },
  });

beforeEach(async () => {
  delete process.env.NODE_ENV;
  memory.db = {
    telegram: { token: "123:fake", chatId: "1" },
    monitor: {},
    collections: { Cold: { addresses: [record()] } },
  };
  alerts = [];
  send = async (_chatId, message) => alerts.push(message);
  mock.method(TelegramClient.prototype, "getMe", async () => ({}));
  mock.method(TelegramClient.prototype, "startPolling", async () => {});
  mock.method(TelegramClient.prototype, "isPolling", () => false);
  mock.method(TelegramClient.prototype, "on", () => {});
  mock.method(TelegramClient.prototype, "onText", () => {});
  mock.method(TelegramClient.prototype, "sendMessage", (...args) => send(...args));
  await telegram.init();
});

afterEach(async () => {
  await telegram.cleanup();
  mock.restoreAll();
  process.env.NODE_ENV = nodeEnv;
});

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test("sends a pending change once, across a reconnect and a restart", async () => {
  await check({ chain_in: 1000 });
  await check({ chain_in: 1000 });
  await telegram.init();
  await check({ chain_in: 1000 });
  memory.db = memory.loadDb();
  await telegram.init();
  await check({ chain_in: 1000 });

  assert.equal(alerts.length, 1);
});

test("alerts for each accepted deposit and spend of the same amount", async () => {
  for (const chain_in of [1000, 0, 1000, 0]) {
    // an accepted balance of 0 is reached again after the deposit is accepted
    await check({ chain_in });
    await accept({ chain_in });
  }

  assert.equal(alerts.length, 4);
});

test("alerts again when a pending balance moves or returns", async () => {
  await check({ mempool_in: 500 });
  await check({ mempool_in: 700 });
  await check({ mempool_in: 700 });
  assert.equal(alerts.length, 2);

  // the transaction leaves the mempool, then another of the same size arrives
  await check({});
  await check({ mempool_in: 700 });
  assert.equal(alerts.length, 3);
});

test("retries a failed send, then sends it once", async () => {
  const delivered = send;
  send = async () => {
    throw new Error("network down");
  };
  await check({ chain_in: 1000 });

  send = delivered;
  await telegram.init();
  await check({ chain_in: 1000 });
  await check({ chain_in: 1000 });

  assert.equal(alerts.length, 1);
});

test("does not repeat an alert for a check that lands during its send", async () => {
  let finish;
  const delivered = send;
  send = (...args) =>
    new Promise((resolve) => {
      finish = () => resolve(delivered(...args));
    });

  const first = check({ chain_in: 1000 });
  const second = check({ chain_in: 1000 });
  finish();
  await Promise.all([first, second]);

  assert.equal(alerts.length, 1);
});

// Keeps each send open until the returned function is called
const holdSends = () => {
  const delivered = send;
  const held = [];
  send = (...args) =>
    new Promise((resolve) => held.push(() => resolve(delivered(...args))));
  return () => held.splice(0).forEach((finish) => finish());
};

const live = () => memory.db.collections.Cold.addresses[0];
const noneAlerted = {
  chain_in: false,
  chain_out: false,
  mempool_in: false,
  mempool_out: false,
};

test("does not mark a balance accepted during its alert as alerted", async () => {
  const finish = holdSends();
  const checking = check({ mempool_in: 500 });
  await accept({ mempool_in: 500 });
  finish();
  await checking;

  assert.deepEqual(live().alerted, noneAlerted);
  assert.deepEqual(memory.loadDb().collections.Cold.addresses[0].alerted, noneAlerted);
});

test("forgets an alerted value when a newer balance was accepted during the send", async () => {
  const finish = holdSends();
  const checking = check({ mempool_in: 500 });
  await check({ mempool_in: 700 });
  await accept({ mempool_in: 700 });
  finish();
  await checking;

  assert.deepEqual(live().alerted, noneAlerted);
});

test("remembers an alert on a record replaced during the send", async () => {
  const finish = holdSends();
  const checking = check({ chain_in: 1000 });
  memory.commit(() => {
    memory.db.collections.Cold.addresses = [{ address, name: "Vault" }];
  });
  const replacement = live();
  finish();

  assert.deepEqual(await checking, { success: true });
  assert.equal(live(), replacement);
  assert.deepEqual(live().alerted, { chain_in: 1000 });
  assert.deepEqual(memory.loadDb().collections.Cold.addresses[0].alerted, {
    chain_in: 1000,
  });
});

test("leaves a record deleted during the send alone", async () => {
  const record = live();
  const finish = holdSends();
  const checking = check({ chain_in: 1000 });
  memory.commit(() => memory.db.collections.Cold.addresses.splice(0));
  finish();

  assert.deepEqual(await checking, { success: true });
  assert.deepEqual(record.alerted, noneAlerted);
});

test("tracks delivery on the record being updated", async () => {
  memory.db.collections.Cold.descriptors = [
    { name: "Savings", addresses: [{ ...record(), index: 0 }], gapLimit: 0 },
  ];

  await check({ chain_in: 1000 }, { descriptorName: "Savings" });
  await check({ chain_in: 1000 }, { descriptorName: "Savings" });

  assert.equal(alerts.length, 1);
});

test("alerts a derived extended key address with its key name in the path", async () => {
  memory.db.collections.Cold.extendedKeys = [
    {
      name: "Trezor",
      addresses: [{ address: derivedAddress, name: "Vault", index: 0, expect: { ...zero } }],
    },
  ];

  await check({ chain_in: 1000 }, { address: derivedAddress, extendedKeyName: "Trezor" });

  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Cold\/Trezor\/Vault/);
  assert.doesNotMatch(alerts[0], /Cold\/Vault/);
});

test("alerts a derived descriptor address with its descriptor name in the path", async () => {
  memory.db.collections.Cold.descriptors = [
    {
      name: "Savings",
      addresses: [{ address: descriptorAddress, name: "Vault", index: 0, expect: { ...zero } }],
      gapLimit: 0,
    },
  ];

  await check({ chain_in: 1000 }, { address: descriptorAddress, descriptorName: "Savings" });

  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Cold\/Savings\/Vault/);
});

test("alerts a standalone address with the collection and name only", async () => {
  await check({ chain_in: 1000 });

  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Cold\/Vault \(/);
});

test("a path from a derived alert selects only the derived address of a shared name", async () => {
  memory.db.collections.Cold.extendedKeys = [
    {
      name: "Trezor",
      addresses: [{ address: derivedAddress, name: "Vault", index: 0, expect: { ...zero } }],
    },
  ];

  await check({ chain_in: 1000 }, { address: derivedAddress, extendedKeyName: "Trezor" });
  const [, path] = alerts[0].match(/\n(\S+) \(/);
  assert.equal(path, "Cold/Trezor/Vault");

  const shown = getAddressMessage(path);
  assert.equal(shown.error, undefined);
  assert.match(shown.message, new RegExp(derivedAddress));
  assert.doesNotMatch(shown.message, new RegExp(address));

  const originalIo = socketIO.io;
  socketIO.io = { emit() {} };
  let accepted;
  try {
    accepted = acceptChanges(path);
  } finally {
    socketIO.io = originalIo;
  }
  assert.equal(accepted.error, undefined);
  const [standalone] = memory.db.collections.Cold.addresses;
  const [derived] = memory.db.collections.Cold.extendedKeys[0].addresses;
  assert.deepEqual(standalone.expect, zero);
  assert.equal(standalone.actual, undefined);
  assert.equal(derived.expect.chain_in, 1000);
});
