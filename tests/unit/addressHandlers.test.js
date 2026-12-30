import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-address-"));
process.env.DATA_DIR = dataDir; // must be set before memory.js loads
const { default: memory } = await import("../../server/lib/memory.js");
const { default: socketIO } = await import("../../server/io/index.js");
const { default: handlers } = await import("../../server/io/handlers.js");
const { default: queue } = await import("../../server/lib/queue/index.js");
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const address = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

// Swaps in an in-memory db and a fake save so the handlers never touch db.json
const withDb = async (collections, saveResult, fn) => {
  const originalDb = memory.db;
  const originalSave = memory.saveDb;
  const originalIo = socketIO.io;
  memory.db = { collections, monitor: { chain_in: "alert" } };
  memory.saveDb = () => saveResult;
  socketIO.io = { emit() {} };
  try {
    return await fn();
  } finally {
    memory.db = originalDb;
    memory.saveDb = originalSave;
    socketIO.io = originalIo;
  }
};

const emptyCollection = () => ({ addresses: [], extendedKeys: [], descriptors: [] });

test("addAddress acknowledges success with success: true", async () => {
  const collections = { Cold: emptyCollection() };
  await withDb(collections, true, async () => {
    const result = await handlers().addAddress({
      data: { collectionName: "Cold", name: "Vault", address },
      io: socketIO.io,
    });
    assert.equal(result.success, true);
    assert.equal(result.error, undefined);
    assert.equal(collections.Cold.addresses.length, 1);
  });
});

test("addAddress acknowledges a duplicate with an error and adds nothing", async () => {
  const collections = {
    Cold: { ...emptyCollection(), addresses: [{ address, name: "Vault" }] },
  };
  await withDb(collections, true, async () => {
    const result = await handlers().addAddress({
      data: { collectionName: "Cold", name: "Again", address },
      io: socketIO.io,
    });
    assert.equal(result.error, "Address already exists in this collection");
    assert.equal(collections.Cold.addresses.length, 1);
  });
});

test("addAddress reports a failed save as an error", async () => {
  await withDb({ Cold: emptyCollection() }, false, async () => {
    const result = await handlers().addAddress({
      data: { collectionName: "Cold", name: "Vault", address },
      io: socketIO.io,
    });
    assert.equal(result.error, "Failed to save address");
  });
});

test("editAddress acknowledges success with success: true", async () => {
  const collections = {
    Cold: { ...emptyCollection(), addresses: [{ address, name: "Vault", trackWebsocket: false }] },
  };
  await withDb(collections, true, async () => {
    const result = await handlers().editAddress({
      data: { collectionName: "Cold", address, name: "Renamed", monitor: {}, trackWebsocket: false },
      io: socketIO.io,
    });
    assert.equal(result.success, true);
    assert.equal(collections.Cold.addresses[0].name, "Renamed");
  });
});

test("editAddress acknowledges an unknown address with an error", async () => {
  await withDb({ Cold: emptyCollection() }, true, async () => {
    const result = await handlers().editAddress({
      data: { collectionName: "Cold", address, name: "Renamed", monitor: {}, trackWebsocket: false },
      io: socketIO.io,
    });
    assert.equal(result.error, "Address not found");
  });
});

test("bulk refresh and deletion keep queue entries scoped to their stored locations", async (t) => {
  const collections = {
    Cold: {
      addresses: [{ address }],
      extendedKeys: [{ name: "Derived", addresses: [{ address }] }],
      descriptors: [{ name: "Derived", addresses: [{ address }] }],
    },
    Backup: { addresses: [{ address }] },
  };
  const originalItems = queue.items;
  queue.items = [];
  t.after(() => {
    queue.items = originalItems;
  });

  const queuedLocations = () =>
    queue.items.map(({ collectionName, extendedKeyName, descriptorName }) => [
      collectionName,
      extendedKeyName ?? null,
      descriptorName ?? null,
    ]);
  const root = ["Cold", null, null];
  const key = ["Cold", "Derived", null];
  const descriptor = ["Cold", null, "Derived"];
  const backup = ["Backup", null, null];

  await withDb(collections, true, async () => {
    const refresh = (data) => handlers().refreshBalance({ data });
    const remove = (data) => handlers().delete({ data, io: socketIO.io });
    const cold = { collectionName: "Cold" };

    assert.deepEqual(await refresh(cold), { success: true });
    assert.deepEqual(await refresh({ collectionName: "Backup" }), { success: true });
    assert.deepEqual(queuedLocations(), [root, key, descriptor, backup]);

    assert.deepEqual(await remove({ ...cold, extendedKeyName: "Derived" }), { success: true });
    assert.deepEqual(queuedLocations(), [root, descriptor, backup]);
    assert.deepEqual(collections.Cold.extendedKeys, []);

    assert.deepEqual(await remove({ ...cold, descriptorName: "Derived" }), { success: true });
    assert.deepEqual(queuedLocations(), [root, backup]);
    assert.deepEqual(collections.Cold.descriptors, []);

    assert.deepEqual(await remove(cold), { success: true });
    assert.deepEqual(queuedLocations(), [backup]);
    assert.deepEqual(Object.keys(collections), ["Backup"]);
  });
});

// BIP32 test vector 1, master public key
const xpub =
  "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";

test("add and edit reject a descriptor that cannot be derived, whatever the batch", async () => {
  const cases = [
    [xpub, "Invalid descriptor: Unsupported descriptor type: "],
    [
      `wsh(multi(3,${xpub}/0/*,${xpub}/1/*))`,
      "Invalid descriptor: A multisig needs 1 to 16 keys and a threshold from 1 to the number of keys",
    ],
  ];
  // a failing index, and a count that derives nothing at all
  const batches = [{}, { skip: -1 }, { initialAddresses: -1 }];
  for (const [descriptor, error] of cases) {
    for (const batch of batches) {
      const existing = { name: "Old", descriptor: "old", addresses: [] };
      const collections = {
        Cold: { ...emptyCollection(), descriptors: [existing] },
      };
      await withDb(collections, true, async () => {
        const data = {
          collectionName: "Cold",
          name: "New",
          descriptor,
          monitor: {},
          ...batch,
        };
        const added = await handlers().addDescriptor({ data, io: socketIO.io });
        const edited = await handlers().editDescriptor({
          data: { ...data, originalName: "Old" },
          io: socketIO.io,
        });
        assert.deepEqual([added, edited], [{ error }, { error }]);
        assert.deepEqual(collections.Cold.descriptors, [existing]);
      });
    }
  }
});

// Each handler that stores a notification override: how to call it and where
// the record it wrote ends up
const notifyTargets = [
  {
    add: "addAddress",
    edit: "editAddress",
    data: { name: "Vault", address, monitor: {} },
    record: (collection) => collection.addresses[0],
  },
  {
    add: "addExtendedKey",
    edit: "editExtendedKey",
    data: { name: "Key", key: xpub, derivationPath: "m/0", initialAddresses: 1, monitor: {} },
    record: (collection) => collection.extendedKeys[0],
  },
  {
    add: "addDescriptor",
    edit: "editDescriptor",
    data: { name: "Desc", descriptor: `wpkh(${xpub}/0/*)`, initialAddresses: 1, monitor: {} },
    record: (collection) => collection.descriptors[0],
  },
];

// The handlers queue balance checks; keep those out of the other tests
const keepQueue = (t) => {
  const originalItems = queue.items;
  queue.items = [];
  t.after(() => {
    queue.items = originalItems;
  });
};

const paddedNotify = [
  [{ chatId: " 12345 " }, { chatId: "12345" }],
  [{ chatId: "   " }, undefined],
];

for (const { add, edit, data, record } of notifyTargets) {
  test(`${add} and ${edit} trim the notification chat ID, and blank clears it`, async (t) => {
    keepQueue(t);
    for (const [notify, expected] of paddedNotify) {
      const collections = { Cold: emptyCollection() };
      await withDb(collections, true, async () => {
        const call = async (handler, override) => {
          const result = await handlers()[handler]({
            data: { collectionName: "Cold", ...data, ...override },
            io: socketIO.io,
          });
          assert.equal(result.success, true, result.error);
          return record(collections.Cold).notify;
        };
        assert.deepEqual(await call(add, { notify }), expected);
        record(collections.Cold).notify = { chatId: "9" };
        assert.deepEqual(await call(edit, { notify }), expected);
      });
    }
  });
}

// editAddress is not listed: it always replaces the override
for (const { add, edit, data, record } of notifyTargets.slice(1)) {
  test(`${edit} without notify keeps the existing override`, async (t) => {
    keepQueue(t);
    const collections = { Cold: emptyCollection() };
    await withDb(collections, true, async () => {
      const call = (handler, override) =>
        handlers()[handler]({
          data: { collectionName: "Cold", ...data, ...override },
          io: socketIO.io,
        });
      await call(add, { notify: { chatId: "9" } });
      assert.equal((await call(edit)).success, true);
      assert.deepEqual(record(collections.Cold).notify, { chatId: "9" });
    });
  });
}

test("editCollection trims the notification chat ID, and blank clears it", async () => {
  for (const [notify, expected] of paddedNotify) {
    const collections = { Cold: { ...emptyCollection(), notify: { chatId: "9" } } };
    await withDb(collections, true, async () => {
      const edit = (data) =>
        handlers().editCollection({ data: { oldName: "Cold", ...data }, io: socketIO.io });
      assert.equal((await edit({})).success, true);
      assert.deepEqual(collections.Cold.notify, { chatId: "9" });
      assert.equal((await edit({ notify })).success, true);
      assert.deepEqual(collections.Cold.notify, expected);
      assert.equal("notify" in collections.Cold, expected !== undefined);
    });
  }
});

// The two kinds of entry that derive their addresses
const derivedTargets = notifyTargets.slice(1).map((target) => ({
  ...target,
  data: { ...target.data, skip: 0, gapLimit: 2 },
}));

const invalidCounts = [
  ...[0, -1, 1.5, "3"].map((value) => ["initialAddresses", value, "Initial Addresses must be a whole number of 1 or more"]),
  ...[-1, 0.5, "1"].map((value) => ["skip", value, "Skip must be a whole number of 0 or more"]),
  ...[-1, 0.5, "1"].map((value) => ["gapLimit", value, "Gap Limit must be a whole number of 0 or more"]),
];

for (const { add, edit, data, record } of derivedTargets) {
  test(`${add} and ${edit} refuse counts that are out of range and change nothing`, async (t) => {
    keepQueue(t);
    const collections = { Cold: emptyCollection() };
    await withDb(collections, true, async () => {
      const call = (handler, override) =>
        handlers()[handler]({
          data: { collectionName: "Cold", ...data, ...override },
          io: socketIO.io,
        });
      for (const [field, value, error] of invalidCounts) {
        assert.deepEqual(await call(add, { [field]: value }), { error });
        assert.deepEqual(collections, { Cold: emptyCollection() });
      }

      assert.deepEqual(await call(add), { success: true });
      const saved = globalThis.structuredClone(collections);
      for (const [field, value, error] of invalidCounts) {
        assert.deepEqual(await call(edit, { [field]: value }), { error });
        assert.deepEqual(collections, saved);
      }
    });
  });

  test(`${add} fills in omitted settings, and ${edit} keeps the saved ones`, async (t) => {
    keepQueue(t);
    const collections = { Cold: emptyCollection() };
    const { initialAddresses, skip, gapLimit, monitor, ...required } = data;
    const settings = () => {
      const { initialAddresses, skip, gapLimit, monitor, addresses } = record(collections.Cold);
      return { initialAddresses, skip, gapLimit, monitor, count: addresses.length };
    };
    await withDb(collections, true, async () => {
      const call = (handler, override) =>
        handlers()[handler]({
          data: { collectionName: "Cold", ...required, ...override },
          io: socketIO.io,
        });
      assert.deepEqual(await call(add), { success: true });
      assert.deepEqual(settings(), {
        initialAddresses: 5,
        skip: 0,
        gapLimit: 2,
        monitor: { chain_in: "alert" },
        count: 5,
      });

      const chosen = { initialAddresses: 3, skip: 1, gapLimit: 0 };
      assert.deepEqual(await call(edit, chosen), { success: true });
      assert.deepEqual(await call(edit), { success: true });
      assert.deepEqual(settings(), {
        ...chosen,
        monitor: { chain_in: "alert" },
        count: 3,
      });
    });
  });

  test(`${add} keeps a gap limit of 0`, async (t) => {
    keepQueue(t);
    const collections = { Cold: emptyCollection() };
    await withDb(collections, true, async () => {
      await handlers()[add]({
        data: { collectionName: "Cold", ...data, gapLimit: 0 },
        io: socketIO.io,
      });
      assert.equal(record(collections.Cold).gapLimit, 0);
    });
  });

  // Earlier versions saved these when the count was below one or missing
  test(`${edit} derives addresses for an entry saved without any`, async (t) => {
    keepQueue(t);
    for (const stored of [0, -1, undefined]) {
      for (const change of [{ initialAddresses: 5 }, { initialAddresses: undefined }]) {
        const existing = { ...data, initialAddresses: stored, addresses: [] };
        const collections = {
          Cold: {
            ...emptyCollection(),
            [add === "addExtendedKey" ? "extendedKeys" : "descriptors"]: [existing],
          },
        };
        await withDb(collections, true, async () => {
          const result = await handlers()[edit]({
            data: { collectionName: "Cold", ...data, ...change },
            io: socketIO.io,
          });
          assert.deepEqual(result, { success: true });
          assert.equal(record(collections.Cold).initialAddresses, 5);
          assert.equal(record(collections.Cold).addresses.length, 5);
        });
      }
    }
  });
}

test("refreshBalance naming nothing queues every collection and broadcasts once", async (t) => {
  keepQueue(t);
  const collections = {
    Cold: {
      addresses: [{ address }],
      extendedKeys: [{ name: "Key", addresses: [{ address }] }],
      descriptors: [{ name: "Desc", addresses: [{ address }] }],
    },
    Backup: { addresses: [{ address }] },
  };
  await withDb(collections, true, async () => {
    const sent = [];
    socketIO.io = { emit: (...event) => sent.push(event) };
    const refresh = (data) => handlers().refreshBalance({ data });

    assert.deepEqual(await refresh({}), { success: true });
    assert.deepEqual(
      queue.items.map(({ collectionName, extendedKeyName, descriptorName }) => [
        collectionName,
        extendedKeyName ?? null,
        descriptorName ?? null,
      ]),
      [
        ["Cold", null, null],
        ["Cold", "Key", null],
        ["Cold", null, "Desc"],
        ["Backup", null, null],
      ]
    );
    assert.deepEqual(sent, [["updateState", { collections, queueLength: 4 }]]);

    // A request that names anything is scoped, even with an empty collection name
    queue.items = [];
    for (const scoped of [
      { collectionName: "" },
      { extendedKeyName: "Key" },
      { descriptorName: "Desc" },
    ]) {
      assert.deepEqual(await refresh(scoped), { success: true });
    }
    assert.deepEqual(queue.items, []);
    assert.deepEqual(await refresh({ collectionName: "Gone" }), {
      error: "Collection not found: Gone",
    });
  });
});
