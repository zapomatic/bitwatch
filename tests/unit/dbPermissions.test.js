import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

// Each case loads memory.js in a child process so startup runs against its own DATA_DIR
const memoryUrl = pathToFileURL(
  path.join(import.meta.dirname, "..", "..", "server", "lib", "memory.js")
).href;
const skip = process.platform === "win32" && "POSIX file modes do not apply";

const mode = (file) => fs.statSync(file).mode & 0o777;

// `setup` runs before memory.js is imported, `body` after it
const runChild = (dataDir, { setup = "", body = "" } = {}) =>
  spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import fs from "node:fs";\n${setup}\nconst { default: memory } = await import(${JSON.stringify(memoryUrl)});\n${body}`,
    ],
    {
      env: { ...process.env, NODE_ENV: "test", DATA_DIR: dataDir },
      encoding: "utf8",
    }
  );

const tempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-perm-"));

const changeAndSave =
  'memory.db.api = `${memory.db.api}/changed`;\nprocess.exitCode = memory.saveDb() ? 0 : 1;';

test("a new data directory is 0700 and a new db.json is 0600", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");

  const result = runChild(dataDir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mode(dataDir), 0o700);
  assert.equal(mode(path.join(dataDir, "db.json")), 0o600);
});

test("an existing data directory keeps its permissions", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  fs.mkdirSync(dataDir, { mode: 0o755 });
  fs.chmodSync(dataDir, 0o755);

  assert.equal(runChild(dataDir).status, 0);
  assert.equal(mode(dataDir), 0o755);
});

test("saveDb keeps db.json at 0600 after a change", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  assert.equal(runChild(dataDir).status, 0);

  const result = runChild(dataDir, { body: changeAndSave });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mode(path.join(dataDir, "db.json")), 0o600);
  assert.match(fs.readFileSync(path.join(dataDir, "db.json"), "utf8"), /\/changed/);
});

test("startup tightens an existing 0644 db.json to 0600", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  assert.equal(runChild(dataDir).status, 0);
  fs.chmodSync(path.join(dataDir, "db.json"), 0o644);

  assert.equal(runChild(dataDir).status, 0);
  assert.equal(mode(path.join(dataDir, "db.json")), 0o600);
});

test("a leftover 0644 db.json.tmp does not make db.json readable by others", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  assert.equal(runChild(dataDir).status, 0);
  const tmp = path.join(dataDir, "db.json.tmp");
  fs.writeFileSync(tmp, "{}");
  fs.chmodSync(tmp, 0o644);

  const result = runChild(dataDir, { body: changeAndSave });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mode(path.join(dataDir, "db.json")), 0o600);
  assert.equal(fs.existsSync(tmp), false);
});

test("startup still works when chmod is not supported", { skip }, (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");
  assert.equal(runChild(dataDir).status, 0);
  fs.chmodSync(path.join(dataDir, "db.json"), 0o644);

  const result = runChild(dataDir, {
    setup: 'fs.chmodSync = () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); };',
    body: 'if (!memory.db.collections) process.exit(1);',
  });
  assert.equal(result.status, 0, result.stderr);
});
