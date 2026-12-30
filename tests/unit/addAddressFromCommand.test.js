import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import memory from "../../server/lib/memory.js";
import socketIO from "../../server/io/index.js";
import { addAddressFromCommand } from "../../server/lib/telegramActions.js";

test("addAddressFromCommand saves the address with default monitor settings", async () => {
  const originalDb = memory.db;
  const originalSave = memory.saveDb;
  const monitor = {
    chain_in: "alert",
    chain_out: "auto-accept",
    mempool_in: "alert",
    mempool_out: "auto-accept",
  };
  memory.db = { ...originalDb, collections: {}, monitor };
  memory.saveDb = () => true;
  const originalIo = socketIO.io;
  socketIO.io = { emit() {} };
  try {
    const address = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
    const result = await addAddressFromCommand(`Cold | Vault | ${address}`);
    assert.equal(result.error, undefined);
    assert.match(result.message, /Added Cold\/Vault/);
    const saved = memory.db.collections.Cold.addresses[0];
    assert.equal(saved.address, address);
    assert.equal(saved.name, "Vault");
    assert.deepEqual(saved.monitor, monitor);
    assert.notEqual(saved.monitor, monitor);
  } finally {
    memory.db = originalDb;
    memory.saveDb = originalSave;
    socketIO.io = originalIo;
  }
});

test("addAddressFromCommand rejects malformed input", async () => {
  const result = await addAddressFromCommand("only one part");
  assert.match(result.error, /Usage/);
});
