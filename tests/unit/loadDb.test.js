import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-load-"));
const { default: memory } = await import("../../server/lib/memory.js");
const { default: detectBalanceChanges } = await import(
  "../../server/lib/detectBalanceChanges.js"
);

const memoryUrl = new URL("../../server/lib/memory.js", import.meta.url).href;
const repoRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

test.after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const monitorFields = ["chain_in", "chain_out", "mempool_in", "mempool_out"];
const pick = (monitor) =>
  Object.fromEntries(monitorFields.map((field) => [field, monitor[field]]));

const globalMonitor = {
  chain_in: "alert",
  chain_out: "alert",
  mempool_in: "alert",
  mempool_out: "alert",
};
const keyMonitor = { chain_in: "auto-accept", chain_out: "alert", mempool_in: "auto-accept", mempool_out: "auto-accept" };
const descMonitor = { chain_in: "alert", chain_out: "auto-accept", mempool_in: "alert", mempool_out: "auto-accept" };

// Shape of a v1.4.0 database: no monitor on addresses, monitors on the parents
const v140Db = () => ({
  api: "https://mempool.space/api",
  monitor: { ...globalMonitor },
  collections: {
    Cold: {
      addresses: [
        {
          address: "bc1qroot",
          name: "Root",
          expect: { ...zero },
          alerted: { ...zero },
          trackWebsocket: true,
          notify: { chatId: " 42 " },
        },
      ],
      extendedKeys: [
        {
          key: "xpub-with-monitor",
          name: "Key",
          derivationPath: "m/84'/0'/0'",
          gapLimit: 5,
          skip: 2,
          initialAddresses: 3,
          monitor: { ...keyMonitor },
          addresses: [
            {
              address: "bc1qkey",
              index: 0,
              name: "Key 0",
              expect: { ...zero },
              alerted: { ...zero },
              trackWebsocket: false,
            },
          ],
        },
        {
          key: "xpub-without-monitor",
          name: "Bare key",
          derivationPath: "m/84'/0'/1'",
          gapLimit: 5,
          skip: 0,
          initialAddresses: 0,
          addresses: [
            {
              address: "bc1qbare",
              index: 0,
              name: "Bare 0",
              expect: { ...zero },
              alerted: { ...zero },
            },
          ],
        },
      ],
      descriptors: [
        {
          descriptor: "wpkh([abcd/0]xpub/0/*)",
          name: "Descriptor",
          gapLimit: 3,
          skip: 0,
          initialAddresses: 0,
          type: "wpkh",
          scriptType: "segwit",
          requiredSignatures: 1,
          totalSignatures: 1,
          monitor: { ...descMonitor },
          addresses: [
            {
              address: "bc1qdesc",
              index: 0,
              name: "Descriptor 0",
              expect: { ...zero },
              alerted: { ...zero },
            },
          ],
        },
      ],
    },
  },
});

// Shape of v1.7.0-rc3 databases: live balances and ephemeral fields were saved
const v170Db = () => {
  const db = v140Db();
  const live = {
    actual: { ...zero, chain_in: 5000 },
    queued: true,
    error: true,
    errorMessage: "timeout",
  };
  const cold = db.collections.Cold;
  Object.assign(cold.addresses[0], { ...live, monitor: { ...globalMonitor } });
  Object.assign(cold.extendedKeys[0].addresses[0], live);
  Object.assign(cold.descriptors[0].addresses[0], live);
  return db;
};

const writeDb = (db) => fs.writeFileSync(memory.dbFile, JSON.stringify(db, null, 2));
const withLoaded = (db, check) => {
  writeDb(db);
  const original = memory.db;
  try {
    memory.db = memory.loadDb();
    return check(memory.db);
  } finally {
    memory.db = original;
  }
};

test("a v1.4.0 database boots with every address and derived set monitored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-boot-"));
  try {
    fs.writeFileSync(path.join(dir, "db.json"), JSON.stringify(v140Db()));
    // Import memory.js in a fresh process so loadDb() runs during module load
    const script = `const { default: m } = await import(${JSON.stringify(memoryUrl)});
      console.log(JSON.stringify(m.db.collections));`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: repoRoot,
      env: { ...process.env, DATA_DIR: dir, NODE_ENV: "test" },
      encoding: "utf8",
    });
    const cold = JSON.parse(out).Cold;
    assert.deepEqual(pick(cold.addresses[0].monitor), globalMonitor);
    assert.deepEqual(pick(cold.extendedKeys[0].addresses[0].monitor), keyMonitor);
    assert.deepEqual(pick(cold.extendedKeys[1].addresses[0].monitor), globalMonitor);
    assert.deepEqual(pick(cold.descriptors[0].addresses[0].monitor), descMonitor);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("loadDb gives every address and derived set its own monitor", () => {
  withLoaded(v140Db(), (db) => {
    const cold = db.collections.Cold;
    const monitors = [
      db.monitor,
      cold.addresses[0].monitor,
      cold.extendedKeys[0].monitor,
      cold.extendedKeys[0].addresses[0].monitor,
      cold.extendedKeys[1].monitor,
      cold.extendedKeys[1].addresses[0].monitor,
      cold.descriptors[0].monitor,
      cold.descriptors[0].addresses[0].monitor,
    ];
    for (let i = 0; i < monitors.length; i++) {
      for (let j = i + 1; j < monitors.length; j++) {
        assert.notEqual(monitors[i], monitors[j], `monitors ${i} and ${j} are shared`);
      }
    }

    cold.addresses[0].monitor.chain_in = "auto-accept";
    assert.equal(db.monitor.chain_in, "alert");
    assert.equal(cold.extendedKeys[1].addresses[0].monitor.chain_in, "alert");
    assert.equal(cold.extendedKeys[0].addresses[0].monitor.chain_in, "auto-accept");
    assert.equal(cold.descriptors[0].addresses[0].monitor.chain_in, "alert");
    assert.equal(cold.extendedKeys[1].monitor.chain_in, "alert");
  });
});

test("loadDb keeps parent monitors on the parent and inherits them for addresses", () => {
  withLoaded(v140Db(), (db) => {
    const cold = db.collections.Cold;
    assert.deepEqual(pick(cold.extendedKeys[0].monitor), keyMonitor);
    assert.deepEqual(pick(cold.descriptors[0].monitor), descMonitor);
    assert.deepEqual(pick(cold.addresses[0].monitor), globalMonitor);
    assert.deepEqual(pick(cold.extendedKeys[1].addresses[0].monitor), globalMonitor);
  });
});

test("loadDb strips live fields and keeps the saved settings", () => {
  withLoaded(v170Db(), (db) => {
    const cold = db.collections.Cold;
    for (const addr of [
      cold.addresses[0],
      cold.extendedKeys[0].addresses[0],
      cold.descriptors[0].addresses[0],
    ]) {
      for (const field of ["actual", "queued", "error", "errorMessage"]) {
        assert.equal(addr[field], undefined, `${field} should be dropped`);
      }
      assert.deepEqual(addr.expect, zero);
      assert.deepEqual(addr.alerted, zero);
      assert.equal(typeof addr.monitor, "object");
    }
    assert.equal(cold.addresses[0].trackWebsocket, true);
    assert.deepEqual(cold.addresses[0].notify, { chatId: "42" });
    assert.equal(cold.extendedKeys[0].addresses[0].index, 0);
    assert.equal(cold.extendedKeys[0].gapLimit, 5);
    assert.equal(cold.extendedKeys[0].skip, 2);
    assert.equal(cold.extendedKeys[0].initialAddresses, 3);
    assert.equal(cold.extendedKeys[0].addresses[0].trackWebsocket, false);
  });
});

test("loadDb gives an empty addresses array to any set that has none", () => {
  const db = v140Db();
  const cold = db.collections.Cold;
  delete cold.addresses;
  delete cold.extendedKeys[0].addresses;
  delete cold.descriptors[0].addresses;
  withLoaded(db, (loaded) => {
    const set = loaded.collections.Cold;
    assert.deepEqual(set.addresses, []);
    assert.deepEqual(set.extendedKeys[0].addresses, []);
    assert.deepEqual(set.descriptors[0].addresses, []);
    assert.deepEqual(set.extendedKeys[1].addresses.length, 1);
  });
});

test("a database whose collections lack addresses loads and saves", () => {
  const db = v140Db();
  delete db.collections.Cold.addresses;
  writeDb(db);
  const original = memory.db;
  try {
    memory.db = memory.loadDb();
    assert.deepEqual(memory.db.collections.Cold.addresses, []);
    assert.equal(memory.saveDb(), true);
    const saved = JSON.parse(fs.readFileSync(memory.dbFile, "utf8"));
    assert.deepEqual(saved.collections.Cold.addresses, []);
  } finally {
    memory.db = original;
  }
});

test("loadDb without collections returns the database unchanged and writes nothing", () => {
  const db = { api: "https://mempool.space/api", monitor: { ...globalMonitor } };
  writeDb(db);
  const before = fs.readFileSync(memory.dbFile, "utf8");
  const loaded = memory.loadDb();
  assert.equal("collections" in loaded, false);
  assert.equal(loaded.api, db.api);
  assert.deepEqual(loaded.monitor, globalMonitor);
  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), before);
});

test("loadDb does not rewrite the file on disk", () => {
  writeDb(v170Db());
  const before = fs.readFileSync(memory.dbFile, "utf8");
  memory.loadDb();
  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), before);
});

test("an auto-accept monitor from a v1.4.0 database is honoured right after load", () => {
  const db = v140Db();
  db.monitor.chain_in = "auto-accept";
  withLoaded(db, (loaded) => {
    const before = fs.readFileSync(memory.dbFile, "utf8");
    const addr = loaded.collections.Cold.addresses[0];
    addr.actual = { ...zero, chain_in: 5000 };
    assert.equal(detectBalanceChanges(addr, "Cold"), null);
    assert.equal(addr.expect.chain_in, 5000);
    assert.equal(fs.readFileSync(memory.dbFile, "utf8"), before);
  });
});
