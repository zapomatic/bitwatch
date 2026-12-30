import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-import-"));
process.env.DATA_DIR = dataDir; // must be set before memory.js loads
const { default: memory } = await import("../../server/lib/memory.js");
const { default: importCollections } = await import(
  "../../server/io/importCollections.js"
);
const { stripEphemeral } = await import("../../client/src/utils/collection.js");
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const monitor = (chain_in) => ({
  chain_in,
  chain_out: "auto-accept",
  mempool_in: "alert",
  mempool_out: "auto-accept",
});

// Every field saveDb writes by hand is set, so forgetting one fails the test.
// Address monitors differ from their parent's and from the default, so a lost
// address monitor cannot be hidden by saveDb falling back to either.
const address = (name, extra) => ({
  address: `addr-${name}`,
  name,
  expect: { chain_in: 5, chain_out: 4, mempool_in: 3, mempool_out: 2 },
  alerted: { chain_in: true, chain_out: false, mempool_in: true, mempool_out: false },
  trackWebsocket: true,
  notify: { chatId: "1" },
  monitor: monitor("auto-accept"),
  ...extra,
});
const derived = {
  gapLimit: 3,
  skip: 1,
  initialAddresses: 1,
  notify: { chatId: "2" },
  monitor: monitor("alert"),
};

// Two of everything, so keeping only the first of any list fails the test.
const extendedKey = (name) => ({
  name,
  key: `zpub-${name}`,
  derivationPath: "m/1",
  ...derived,
  addresses: [
    address(`${name} 1`, { index: 1 }),
    address(`${name} 2`, { index: 2 }),
  ],
});
const descriptor = (name) => ({
  name,
  descriptor: `wsh(${name})`,
  type: "multi",
  scriptType: "wsh",
  requiredSignatures: 2,
  totalSignatures: 3,
  ...derived,
  addresses: [
    address(`${name} 1`, { index: 1 }),
    address(`${name} 2`, { index: 2 }),
  ],
});
const collection = (name) => ({
  notify: { chatId: "3" },
  addresses: [address(`${name} a`), address(`${name} b`)],
  extendedKeys: [extendedKey(`${name} key a`), extendedKey(`${name} key b`)],
  descriptors: [descriptor(`${name} multi a`), descriptor(`${name} multi b`)],
});

const exported = { Cold: collection("cold"), Hot: collection("hot") };

const importData = (collections) =>
  importCollections({
    data: { collections: JSON.parse(JSON.stringify(collections)) },
    io: { emit() {} },
  });

// loadDb re-reads db.json, which is what a restart does.
test("an imported watch list is still complete after a restart", async () => {
  memory.db.collections = { Old: { addresses: [address("old")] } };
  assert.deepEqual(await importData(exported), { success: true });
  assert.deepEqual(memory.loadDb().collections, exported);
});

test("a rejected import leaves the saved watch list unchanged", async () => {
  memory.db.collections = JSON.parse(JSON.stringify(exported));
  memory.saveDb();
  const saved = fs.readFileSync(memory.dbFile, "utf8");

  // A valid collection first: none of an import may be applied if any is bad.
  const result = await importData({
    Fine: { addresses: [address("fine")] },
    Broken: {},
  });

  assert.match(result.error, /Broken/);
  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), saved);
  assert.deepEqual(memory.db.collections, exported);
});

test("an array of collections is rejected and the saved watch list is kept", async () => {
  memory.db.collections = JSON.parse(JSON.stringify(exported));
  memory.saveDb();
  const saved = fs.readFileSync(memory.dbFile, "utf8");

  const result = await importCollections({
    data: { collections: [] },
    io: { emit() {} },
  });

  assert.match(result.error, /Invalid collections data/);
  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), saved);
  assert.deepEqual(memory.db.collections, exported);
});

const live = {
  actual: { chain_in: 9, chain_out: 0, mempool_in: 0, mempool_out: 0 },
  queued: true,
  error: true,
  errorMessage: "boom",
};
// Root and derived addresses, each with the running server's fields and no monitor
const liveList = () => {
  const list = JSON.parse(JSON.stringify(exported));
  for (const { addresses, extendedKeys, descriptors } of Object.values(list)) {
    for (const set of [{ addresses }, ...extendedKeys, ...descriptors]) {
      set.addresses.forEach((addr) => {
        Object.assign(addr, live);
        delete addr.monitor;
      });
    }
  }
  return list;
};
const allSets = (list) =>
  Object.values(list).flatMap((c) => [c, ...c.extendedKeys, ...c.descriptors]);

test("an import drops live balance state and fills in missing monitors", async () => {
  let sent;
  const result = await importCollections({
    data: { collections: liveList() },
    io: { emit: (event, state) => (sent = state) },
  });
  assert.deepEqual(result, { success: true });
  assert.equal(sent.collections, memory.db.collections);

  for (const set of allSets(memory.db.collections)) {
    // A root address falls back to the default, a derived one to its parent
    const fallback = set.monitor ?? memory.db.monitor;
    for (const addr of set.addresses) {
      assert.equal(addr.actual, null);
      assert.equal(addr.error, false);
      assert.equal(addr.errorMessage, null);
      assert.ok(!("queued" in addr));
      assert.deepEqual(addr.monitor, fallback);
    }
  }
});

test("an export carries no live balance state", () => {
  for (const set of allSets(stripEphemeral(liveList()))) {
    for (const addr of set.addresses) {
      for (const field of Object.keys(live)) assert.ok(!(field in addr), field);
      assert.ok(addr.address);
    }
  }
});

test("null records are rejected instead of throwing", async () => {
  for (const bad of [
    null,
    { addresses: [null] },
    { addresses: [], extendedKeys: [null] },
    { addresses: [], descriptors: {} },
    {
      addresses: [],
      extendedKeys: [{ ...extendedKey("k"), addresses: [null] }],
    },
  ]) {
    const result = await importData({ Bad: bad });
    assert.match(result.error, /^Invalid .*\bBad$/);
  }
});

test("derived addresses and string fields are checked, and a rejected import changes nothing", async () => {
  // Each bad edit is applied to a fresh copy of the export
  const bad = [
    ["address.address missing", (c) => delete c.addresses[0].address],
    ["address.address not a string", (c) => (c.addresses[0].address = 5)],
    ["address.name not a string", (c) => (c.addresses[0].name = 7)],
    ["address.expect an array", (c) => (c.addresses[0].expect = [])],
    ["extKey address missing", (c) => delete c.extendedKeys[0].addresses[1].address],
    ["extKey address null", (c) => (c.extendedKeys[0].addresses[1].address = null)],
    ["extKey address name not a string", (c) => (c.extendedKeys[0].addresses[0].name = {})],
    ["extKey address expect missing", (c) => delete c.extendedKeys[0].addresses[0].expect],
    ["extKey key not a string", (c) => (c.extendedKeys[0].key = 5)],
    ["extKey name not a string", (c) => (c.extendedKeys[0].name = [])],
    ["extKey derivationPath not a string", (c) => (c.extendedKeys[0].derivationPath = 3)],
    ["descriptor address missing", (c) => delete c.descriptors[0].addresses[0].address],
    ["descriptor address expect not an object", (c) => (c.descriptors[0].addresses[1].expect = "x")],
    ["descriptor address name not a string", (c) => (c.descriptors[1].addresses[0].name = 2)],
    ["descriptor not a string", (c) => (c.descriptors[0].descriptor = 9)],
    ["descriptor name not a string", (c) => (c.descriptors[1].name = null)],
  ];
  for (const [label, edit] of bad) {
    memory.db.collections = JSON.parse(JSON.stringify(exported));
    memory.saveDb();
    const saved = fs.readFileSync(memory.dbFile, "utf8");

    const input = JSON.parse(JSON.stringify(exported));
    edit(input.Cold);
    const result = await importCollections({
      data: { collections: input },
      io: { emit() {} },
    });

    assert.match(result.error, /^Invalid .* structure in collection Cold$/, label);
    assert.deepEqual(memory.db.collections, exported, label);
    assert.equal(fs.readFileSync(memory.dbFile, "utf8"), saved, label);
  }
});
