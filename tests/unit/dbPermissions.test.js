import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const memoryUrl = new URL("../../server/lib/memory.js", import.meta.url).href;
const skip = process.platform === "win32" && "POSIX file modes do not apply";
const CHANGE = "memory.db.api += '/changed'; if (!memory.saveDb()) process.exit(1);";
const NO_CHMOD = "fs.chmodSync = () => { throw new Error('not supported'); };";

const mode = (file) => fs.statSync(file).mode & 0o777;
const writeReadable = (file, contents) => {
  fs.writeFileSync(file, contents);
  fs.chmodSync(file, 0o644);
};

// Startup runs when memory.js loads, so each start is a process of its own
const start = (dataDir, { before = "", after = "" } = {}) => {
  const script = `import fs from "node:fs"; ${before}
    const { default: memory } = await import(${JSON.stringify(memoryUrl)}); ${after}`;
  const { status, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script],
    { env: { ...process.env, NODE_ENV: "test", DATA_DIR: dataDir }, encoding: "utf8" }
  );
  assert.equal(status, 0, stderr);
};

const paths = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-modes-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  const dbFile = path.join(dataDir, "db.json");
  return { dataDir, dbFile, tmpFile: `${dbFile}.tmp` };
};

test("a new data directory and database are private, and stay so", { skip }, (t) => {
  const { dataDir, dbFile } = paths(t);
  start(dataDir);
  assert.equal(mode(dataDir), 0o700);
  assert.equal(mode(dbFile), 0o600);

  start(dataDir, { after: CHANGE });
  assert.match(fs.readFileSync(dbFile, "utf8"), /\/changed/);
  assert.equal(mode(dbFile), 0o600);
});

test("startup makes the files of an older version private", { skip }, (t) => {
  const { dataDir, dbFile, tmpFile } = paths(t);
  start(dataDir);
  fs.chmodSync(dataDir, 0o755);
  writeReadable(dbFile, fs.readFileSync(dbFile));
  writeReadable(tmpFile, "{");

  start(dataDir);
  assert.equal(mode(dbFile), 0o600);
  assert.equal(fs.existsSync(tmpFile), false);
  // It may be a mounted folder that other accounts are meant to reach
  assert.equal(mode(dataDir), 0o755);
});

test("startup and saving work where chmod is not supported", { skip }, (t) => {
  const { dataDir, dbFile } = paths(t);
  start(dataDir);
  start(dataDir, { before: NO_CHMOD, after: CHANGE });
  assert.match(fs.readFileSync(dbFile, "utf8"), /\/changed/);
});
