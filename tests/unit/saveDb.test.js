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
