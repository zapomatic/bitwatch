import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-save-"));
const { default: memory } = await import("../../server/lib/memory.js");

test.after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true }));

test("saveDb writes only changed data and retries failed writes", (t) => {
  const write = t.mock.method(fs, "writeFileSync");

  assert.equal(memory.saveDb(), true);
  assert.equal(memory.saveDb(), true);
  assert.equal(write.mock.callCount(), 1);

  const original = memory.db.api;
  memory.db.api = `${original}/changed`;
  write.mock.mockImplementationOnce(() => {
    throw new Error("disk full");
  });
  assert.throws(() => memory.saveDb(), /disk full/);
  assert.equal(memory.saveDb(), true);
  assert.equal(write.mock.callCount(), 3);
  assert.equal(memory.loadDb().api, `${original}/changed`);

  // A failed write may leave a partial file, so reverting must write again
  memory.db.api = original;
  write.mock.mockImplementationOnce(() => {
    throw new Error("disk full");
  });
  assert.throws(() => memory.saveDb(), /disk full/);
  memory.db.api = `${original}/changed`;
  assert.equal(memory.saveDb(), true);
  assert.equal(write.mock.callCount(), 5);
});

test("saveDb recreates a deleted database file", () => {
  memory.saveDb();
  fs.rmSync(memory.dbFile);
  assert.equal(memory.saveDb(), true);
  assert.equal(fs.existsSync(memory.dbFile), true);
});
