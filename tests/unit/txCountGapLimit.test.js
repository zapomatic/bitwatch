import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { after, mock, test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-txcount-"));
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
process.env.DATA_DIR = dataDir;

const { default: memory } = await import("../../server/lib/memory.js");
const { default: getAddressBalance } = await import(
  "../../server/lib/getAddressBalance.js"
);
const { default: handleBalanceUpdate } = await import(
  "../../server/lib/handleBalanceUpdate.js"
);
const { default: hasAddressActivity } = await import(
  "../../server/lib/hasAddressActivity.js"
);
const { default: detectBalanceChanges } = await import(
  "../../server/lib/detectBalanceChanges.js"
);
const { deriveAddresses } = await import("../../server/lib/descriptors.js");
const { default: queue } = await import("../../server/lib/queue/index.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: editExtendedKey } = await import(
  "../../server/io/editExtendedKey.js"
);
const { default: editDescriptor } = await import(
  "../../server/io/editDescriptor.js"
);
const { default: deleteHandler } = await import("../../server/io/delete.js");
const { default: socketIO } = await import("../../server/io/index.js");

const bip32 = BIP32Factory(ecc);
const xpub = bip32.fromSeed(Buffer.alloc(32, 7)).neutered().toBase58();
const descriptor = `wpkh(${xpub}/0/*)`;
const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };

// A Fulcrum-style reply: the funded and spent sums are net, so a spent
// address reports zero sums and only its tx_count shows it was used.
const spentOnChain = { ...zero, tx_count: 2 };

test("hasAddressActivity counts an address with zero sums and a tx_count", () => {
  assert.equal(
    hasAddressActivity({ actual: { ...zero, tx_count: 2 }, expect: { ...zero } }),
    true
  );
  assert.equal(
    hasAddressActivity({ actual: { ...zero, tx_count: 0 }, expect: { ...zero } }),
    false
  );
  assert.equal(
    hasAddressActivity({ actual: { ...zero }, expect: { ...zero } }),
    false
  );
  // Gross-sum replies (Esplora) still count through their sums.
  assert.equal(
    hasAddressActivity({ actual: { ...zero, chain_in: 1000 }, expect: { ...zero } }),
    true
  );
});

test("detectBalanceChanges ignores a tx_count change on its own", () => {
  const addr = {
    address: "bc1qtest",
    name: "Vault",
    expect: { ...zero },
    actual: { ...zero, tx_count: 2 },
    monitor: {},
  };
  assert.equal(detectBalanceChanges(addr, "Cold"), null);

  addr.actual = { ...zero, tx_count: 3 };
  assert.equal(detectBalanceChanges(addr, "Cold"), null);
});

test("detectBalanceChanges reports only balance fields when a balance also changes", () => {
  const addr = {
    address: "bc1qtest",
    name: "Vault",
    expect: { ...zero },
    actual: { ...zero, chain_in: 1000, tx_count: 1 },
    monitor: {},
  };
  assert.deepEqual(detectBalanceChanges(addr, "Cold"), { chain_in: 1000 });
});

test("getAddressBalance adds chain and mempool tx_count to actual", async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        chain_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 2 },
        mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 1 },
      })
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  memory.db = { ...(memory.db || {}), api: `http://127.0.0.1:${server.address().port}` };
  try {
    const r = await getAddressBalance("addr");
    assert.equal(r.error, undefined);
    assert.equal(r.actual.tx_count, 3);
    assert.equal(r.actual.chain_in, 0);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("getAddressBalance reports tx_count as 0 when the reply omits it", async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ chain_stats: { funded_txo_sum: 5 } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  memory.db = { ...(memory.db || {}), api: `http://127.0.0.1:${server.address().port}` };
  try {
    const r = await getAddressBalance("addr");
    assert.equal(r.actual.tx_count, 0);
    assert.equal(r.actual.chain_in, 5);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("handleBalanceUpdate stores tx_count with the balance", async () => {
  memory.db = {
    telegram: {},
    monitor: {},
    collections: {
      Cold: {
        addresses: [
          { address: "bc1qstored", name: "Vault", expect: { ...zero }, actual: null },
        ],
      },
    },
  };
  await handleBalanceUpdate({
    address: "bc1qstored",
    balance: { actual: { ...zero, tx_count: 4 } },
    collectionName: "Cold",
  });
  assert.equal(memory.db.collections.Cold.addresses[0].actual.tx_count, 4);
});

test("gap limit derives past a run of Fulcrum-style spent addresses", async () => {
  const gapLimit = 2;
  const used = 8; // indexes 0-7 were used and fully spent
  const initial = deriveAddresses(descriptor, 0, 5).data.map((derived) => ({
    address: derived.address,
    name: `Savings ${derived.index}`,
    index: derived.index,
    expect: { ...zero },
    actual: null,
    error: false,
    errorMessage: null,
    monitor: {},
  }));
  const parent = { name: "Savings", descriptor, gapLimit, monitor: {}, addresses: initial };
  memory.db = {
    telegram: {},
    monitor: {},
    collections: { Cold: { addresses: [], descriptors: [parent] } },
  };

  // Check every address that has no balance yet, until none are left.
  for (let pass = 0; pass < 20; pass++) {
    const pending = parent.addresses.filter((a) => a.actual === null);
    if (pending.length === 0) break;
    for (const addr of pending) {
      await handleBalanceUpdate({
        address: addr.address,
        balance: { actual: addr.index < used ? spentOnChain : zero },
        collectionName: "Cold",
        descriptorName: "Savings",
      });
    }
  }

  const maxIndex = Math.max(...parent.addresses.map((a) => a.index));
  assert.equal(maxIndex, used + gapLimit - 1);
});

for (const kind of ["descriptor", "extended key"]) {
  test(`gap limit expansion enqueues each new address: ${kind}`, async () => {
    const isDescriptor = kind === "descriptor";
    const first = deriveAddresses(descriptor, 0, 1).data[0];
    const parent = {
      name: "Savings",
      ...(isDescriptor ? { descriptor } : { key: xpub, derivationPath: "m/0" }),
      gapLimit: 2,
      monitor: {},
      addresses: [
        { address: first.address, name: "Savings 0", index: 0, expect: { ...zero }, actual: null, monitor: {} },
      ],
    };
    memory.db = {
      telegram: {},
      monitor: {},
      collections: {
        Cold: {
          addresses: [],
          [isDescriptor ? "descriptors" : "extendedKeys"]: [parent],
        },
      },
    };
    queue.items = [];
    const location = isDescriptor
      ? { collectionName: "Cold", descriptorName: "Savings", extendedKeyName: undefined }
      : { collectionName: "Cold", extendedKeyName: "Savings", descriptorName: undefined };

    await handleBalanceUpdate({
      address: first.address,
      balance: { actual: spentOnChain },
      ...location,
    });

    const derived = parent.addresses.filter((a) => a.index > 0);
    assert.equal(derived.length, 2);
    assert.deepEqual(derived.map((a) => a.queued), [true, true]);
    assert.deepEqual(
      queue.items,
      derived.map((a) => ({ ...location, testResponse: undefined, address: a.address }))
    );
    queue.items = [];
  });
}

// One used address under a parent with a gap limit, checked with an alert whose
// send stays open while `change` runs
const changeDuringAlert = async (kind, change) => {
  const isDescriptor = kind === "descriptor";
  const first = deriveAddresses(descriptor, 0, 1).data[0];
  const parent = {
    name: "Savings",
    ...(isDescriptor ? { descriptor } : { key: xpub, derivationPath: "m/0" }),
    gapLimit: 2,
    initialAddresses: 1,
    skip: 0,
    monitor: {},
    addresses: [
      { address: first.address, name: "Savings 0", index: 0, expect: { ...zero }, actual: null, monitor: {} },
    ],
  };
  memory.db = {
    telegram: {},
    monitor: {},
    collections: {
      Cold: {
        addresses: [],
        extendedKeys: isDescriptor ? [] : [parent],
        descriptors: isDescriptor ? [parent] : [],
      },
    },
  };
  // The edit and delete handlers broadcast through the socket server
  socketIO.io = { emit() {} };
  let finish;
  mock.method(
    telegram,
    "notifyBalanceChange",
    () => new Promise((resolve) => (finish = resolve))
  );
  const checking = handleBalanceUpdate({
    address: first.address,
    balance: { actual: { ...spentOnChain, chain_in: 1000 } },
    collectionName: "Cold",
    [isDescriptor ? "descriptorName" : "extendedKeyName"]: "Savings",
  });
  await change({ parent, address: first.address });
  queue.items = [];
  finish(true);
  const result = await checking;
  mock.restoreAll();
  socketIO.io = null;
  return { parent, result };
};

for (const kind of ["descriptor", "extended key"]) {
  const isDescriptor = kind === "descriptor";
  const list = isDescriptor ? "descriptors" : "extendedKeys";
  const nameField = isDescriptor ? "descriptorName" : "extendedKeyName";
  const io = { emit() {} };

  test(`gap expansion follows an edit made during an alert: ${kind}`, async () => {
    const { parent } = await changeDuringAlert(kind, async ({ parent }) => {
      const { addresses, ...fields } = parent;
      const edit = isDescriptor ? editDescriptor : editExtendedKey;
      const result = await edit({
        data: { ...fields, collectionName: "Cold", gapLimit: 3 },
        io,
      });
      assert.deepEqual(result, { success: true });
    });

    const live = memory.db.collections.Cold[list][0];
    assert.notEqual(live, parent);
    assert.equal(parent.addresses.length, 1);
    assert.deepEqual(live.addresses.map((a) => a.index), [0, 1, 2, 3]);
    assert.equal(live.addresses[0].alerted.chain_in, 1000);
    assert.equal(queue.items.length, 3);
    assert.equal(memory.loadDb().collections.Cold[list][0].addresses.length, 4);
    queue.items = [];
  });

  for (const target of ["address", "parent", "collection"]) {
    test(`deleting the ${target} during an alert derives nothing: ${kind}`, async () => {
      const { parent, result } = await changeDuringAlert(
        kind,
        async ({ address }) => {
          await deleteHandler({
            data: {
              collectionName: "Cold",
              ...(target !== "collection" && { [nameField]: "Savings" }),
              ...(target === "address" && { address }),
            },
            io,
          });
        }
      );

      assert.deepEqual(result, { success: true });
      assert.equal(queue.items.length, 0);
      assert.equal(parent.addresses.length, target === "address" ? 0 : 1);
      assert.notEqual(parent.addresses[0]?.alerted.chain_in, 1000);
    });
  }
}
