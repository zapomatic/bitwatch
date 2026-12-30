import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { test } from "node:test";

// memory.js reads DATA_DIR when it loads, so point it at a temporary directory
// before importing anything that depends on it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-api-settings-"));
process.env.DATA_DIR = dataDir;
const { default: memory } = await import("../../server/lib/memory.js");
const { default: saveConfig } = await import("../../server/io/saveConfig.js");

test.after(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Shape of a database written by v1.4.5: no apiDelay field.
const v145Db = {
  api: "https://mempool.space",
  apiParallelLimit: 3,
  collections: {},
};

test("loading a v1.4.5 database fills in apiDelay and keeps apiParallelLimit", () => {
  fs.writeFileSync(memory.dbFile, JSON.stringify(v145Db));
  const db = memory.loadDb();
  assert.equal(db.apiDelay, 5000);
  assert.equal(db.apiParallelLimit, 3);
});

test("loading a database with a blank apiParallelLimit uses the sample value", () => {
  fs.writeFileSync(
    memory.dbFile,
    JSON.stringify({ ...v145Db, apiDelay: "2000", apiParallelLimit: "" })
  );
  const db = memory.loadDb();
  assert.equal(db.apiDelay, 2000);
  assert.equal(db.apiParallelLimit, 1);
});

test("saving a blank, zero or non-numeric API delay or limit is rejected", async (t) => {
  const saveDb = t.mock.method(memory, "saveDb", () => true);
  const io = new EventEmitter();
  const before = { apiDelay: 2000, apiParallelLimit: 4 };
  memory.db = { api: "https://mempool.space", ...before, collections: {} };
  const base = { api: "https://mempool.space", apiDelay: 2000, apiParallelLimit: 4 };

  for (const override of [
    { apiParallelLimit: "" },
    { apiParallelLimit: 0 },
    { apiParallelLimit: "abc" },
    { apiDelay: "" },
    { apiDelay: -5 },
    { apiDelay: undefined },
  ]) {
    const result = await saveConfig({ io, data: { ...base, ...override } });
    assert.ok(result.error, `expected an error for ${JSON.stringify(override)}`);
  }

  assert.equal(memory.db.apiDelay, before.apiDelay);
  assert.equal(memory.db.apiParallelLimit, before.apiParallelLimit);
  assert.equal(saveDb.mock.callCount(), 0);
});

test("saving numeric strings stores them as numbers", async (t) => {
  t.mock.method(memory, "saveDb", () => true);
  const io = new EventEmitter();
  memory.db = { api: "https://mempool.space", apiDelay: 2000, apiParallelLimit: 4, collections: {} };

  const result = await saveConfig({
    io,
    data: { api: "https://mempool.space", apiDelay: "3000", apiParallelLimit: "2" },
  });
  assert.deepEqual(result, { success: true });
  assert.equal(memory.db.apiDelay, 3000);
  assert.equal(memory.db.apiParallelLimit, 2);
});
