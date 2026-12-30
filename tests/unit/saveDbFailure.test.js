import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// Point the database at a scratch directory before memory.js loads, so the
// test never touches a real server/data/db.json.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-savedb-"));
process.env.DATA_DIR = dataDir;
const { default: memory } = await import("../../server/lib/memory.js");

test("saveDb replaces db.json and leaves no temporary file", () => {
  memory.db.apiDelay = 4321;

  assert.equal(memory.saveDb(), true);

  const saved = JSON.parse(fs.readFileSync(memory.dbFile, "utf8"));
  assert.equal(saved.apiDelay, 4321);
  assert.equal(fs.existsSync(`${memory.dbFile}.tmp`), false);
});

test("a failed save keeps the previous db.json and returns false", (t) => {
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  t.mock.method(console, "error", () => {});
  assert.equal(memory.saveDb(), true);
  const before = fs.readFileSync(memory.dbFile, "utf8");

  // A directory at the temporary path makes the write fail, like a full disk.
  const tmpFile = `${memory.dbFile}.tmp`;
  fs.mkdirSync(tmpFile);
  t.after(() => fs.rmSync(tmpFile, { recursive: true, force: true }));
  memory.db.apiDelay = 999;

  assert.equal(memory.saveDb(), false);

  assert.equal(fs.readFileSync(memory.dbFile, "utf8"), before);
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(memory.dbFile, "utf8")));
});
