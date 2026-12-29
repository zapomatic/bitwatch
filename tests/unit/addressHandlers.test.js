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
