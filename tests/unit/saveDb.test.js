import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-save-"));
const { default: memory } = await import("../../server/lib/memory.js");

test.after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true }));

test("saveDb writes only when the file differs", (t) => {
  memory.saveDb();
  const write = t.mock.method(fs, "writeFileSync");

  assert.equal(memory.saveDb(), true);
  assert.equal(write.mock.callCount(), 0);

  memory.db.api = `${memory.db.api}/changed`;
  assert.equal(memory.saveDb(), true);
  assert.equal(write.mock.callCount(), 1);
  assert.equal(memory.loadDb().api, memory.db.api);
});

test("saveDb retries a write that failed partway", (t) => {
  memory.db.api = `${memory.db.api}/retry`;
  const write = t.mock.method(fs, "writeFileSync");
  write.mock.mockImplementationOnce((file) => {
    fs.truncateSync(file, 1);
    throw new Error("disk full");
  });

  const before = fs.readFileSync(memory.dbFile, "utf8");
  assert.equal(memory.saveDb(), false);
  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), before);
  assert.equal(memory.saveDb(), true);
  assert.equal(memory.loadDb().api, memory.db.api);
});

test("saveDb recreates a deleted database file", () => {
  fs.rmSync(memory.dbFile);
  assert.equal(memory.saveDb(), true);
  assert.equal(memory.loadDb().api, memory.db.api);
});

test("saveDb preserves address and monitor shapes for every address source", () => {
  const originalDb = memory.db;
  const globalMonitor = {
    chain_in: 1,
    chain_out: 2,
    mempool_in: 3,
    mempool_out: 4,
    legacy: "kept by fallback",
  };
  const keyMonitor = {
    chain_in: 11,
    chain_out: 12,
    mempool_in: 13,
    mempool_out: 14,
    transient: "removed",
  };
  const descriptorMonitor = {
    chain_in: 21,
    chain_out: 22,
    mempool_in: 23,
    mempool_out: 24,
    transient: "removed",
  };
  const ownMonitor = {
    chain_in: 31,
    chain_out: 32,
    mempool_in: 33,
    mempool_out: 34,
    transient: "removed",
  };
  const addr = (address, monitor, index) => ({
    address,
    name: `${address} name`,
    index,
    expect: 0.5,
    alerted: false,
    trackWebsocket: true,
    notify: { chatId: "42", extra: "removed" },
    monitor,
    actual: 1,
    error: "temporary",
    queued: true,
    collectionName: "request only",
  });
  const monitorFields = (monitor) => ({
    chain_in: monitor.chain_in,
    chain_out: monitor.chain_out,
    mempool_in: monitor.mempool_in,
    mempool_out: monitor.mempool_out,
  });
  const addressRecord = (address, monitor, index) => ({
    address,
    name: `${address} name`,
    ...(index === undefined ? {} : { index }),
    expect: 0.5,
    alerted: false,
    trackWebsocket: true,
    notify: { chatId: "42" },
    monitor,
  });

  memory.db = {
    monitor: globalMonitor,
    collections: {
      sample: {
        addresses: [
          addr("root-own", ownMonitor, 99),
          addr("root-global", undefined),
        ],
        extendedKeys: [
          {
            key: "xpub-own",
            name: "key with monitor",
            derivationPath: "m/0",
            gapLimit: 5,
            skip: 0,
            initialAddresses: 0,
            notify: undefined,
            monitor: keyMonitor,
            addresses: [
              addr("key-own", ownMonitor, 7),
              addr("key-inherited", undefined, 8),
            ],
          },
          {
            key: "xpub-global",
            name: "key without monitor",
            derivationPath: "m/1",
            gapLimit: 5,
            skip: 0,
            initialAddresses: 0,
            notify: undefined,
            monitor: undefined,
            addresses: [addr("key-global", undefined, 9)],
          },
        ],
        descriptors: [
          {
            descriptor: "wpkh([abcd/0]xpub/0/*)",
            name: "descriptor with monitor",
            gapLimit: 5,
            skip: 0,
            initialAddresses: 0,
            type: "wpkh",
            scriptType: "segwit",
            requiredSignatures: 1,
            totalSignatures: 1,
            notify: undefined,
            monitor: descriptorMonitor,
            addresses: [
              addr("descriptor-own", ownMonitor, 10),
              addr("descriptor-inherited", undefined, 11),
            ],
          },
          {
            descriptor: "wpkh([abcd/1]xpub/0/*)",
            name: "descriptor without monitor",
            gapLimit: 5,
            skip: 0,
            initialAddresses: 0,
            type: "wpkh",
            scriptType: "segwit",
            requiredSignatures: 1,
            totalSignatures: 1,
            notify: undefined,
            monitor: undefined,
            addresses: [addr("descriptor-global", undefined, 12)],
          },
        ],
      },
    },
  };

  try {
    assert.equal(memory.saveDb(), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(memory.dbFile, "utf8")), JSON.parse(JSON.stringify({
      monitor: globalMonitor,
      collections: {
        sample: {
          notify: undefined,
          addresses: [
            addressRecord("root-own", monitorFields(ownMonitor)),
            addressRecord("root-global", globalMonitor),
          ],
          extendedKeys: [
            {
              key: "xpub-own",
              name: "key with monitor",
              derivationPath: "m/0",
              gapLimit: 5,
              skip: 0,
              initialAddresses: 0,
              notify: undefined,
              monitor: monitorFields(keyMonitor),
              addresses: [
                addressRecord("key-own", monitorFields(ownMonitor), 7),
                addressRecord("key-inherited", monitorFields(keyMonitor), 8),
              ],
            },
            {
              key: "xpub-global",
              name: "key without monitor",
              derivationPath: "m/1",
              gapLimit: 5,
              skip: 0,
              initialAddresses: 0,
              notify: undefined,
              monitor: globalMonitor,
              addresses: [addressRecord("key-global", globalMonitor, 9)],
            },
          ],
          descriptors: [
            {
              descriptor: "wpkh([abcd/0]xpub/0/*)",
              name: "descriptor with monitor",
              gapLimit: 5,
              skip: 0,
              initialAddresses: 0,
              type: "wpkh",
              scriptType: "segwit",
              requiredSignatures: 1,
              totalSignatures: 1,
              notify: undefined,
              monitor: monitorFields(descriptorMonitor),
              addresses: [
                addressRecord("descriptor-own", monitorFields(ownMonitor), 10),
                addressRecord("descriptor-inherited", monitorFields(descriptorMonitor), 11),
              ],
            },
            {
              descriptor: "wpkh([abcd/1]xpub/0/*)",
              name: "descriptor without monitor",
              gapLimit: 5,
              skip: 0,
              initialAddresses: 0,
              type: "wpkh",
              scriptType: "segwit",
              requiredSignatures: 1,
              totalSignatures: 1,
              notify: undefined,
              monitor: globalMonitor,
              addresses: [addressRecord("descriptor-global", globalMonitor, 12)],
            },
          ],
        },
      },
    })));
  } finally {
    memory.db = originalDb;
    memory.saveDb();
  }
});
