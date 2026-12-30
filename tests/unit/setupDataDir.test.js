import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const unitDir = import.meta.dirname;
const repoRoot = path.join(unitDir, "..", "..");
const scriptsDir = path.join(repoRoot, "scripts");
const setupFile = path.join(unitDir, "setup-data-dir.js");

// Any quoted path into server/, so that dynamic imports and servers started as
// child processes count as well as static imports.
const serverPath = /["'`](?:\.{1,2}\/)*server\//;
const firstImport = /^import\s+(?:[^"';]*\sfrom\s+)?["']([^"']+)["']/m;

const filesLoadingServerCode = (dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith(".js"))
    .map((name) => {
      const file = path.join(dir, name);
      return { file, source: fs.readFileSync(file, "utf8") };
    })
    .filter(({ source }) => serverPath.test(source));

const unprotectedFiles = (files) =>
  files
    .filter(({ file, source }) => {
      const specifier = source.match(firstImport)?.[1] ?? "";
      return path.resolve(path.dirname(file), specifier) !== setupFile;
    })
    .map(({ file }) => path.relative(repoRoot, file));

test("unit test files that load server code import setup-data-dir.js first", () => {
  const serverFiles = filesLoadingServerCode(unitDir);
  assert.ok(serverFiles.length > 0, "found no unit tests that load server code");

  assert.deepEqual(
    unprotectedFiles(serverFiles),
    [],
    "Run directly, these files would use the real server/data folder. Make setup-data-dir.js their first import."
  );
});

test("scripts that load server code import setup-data-dir.js first", () => {
  const serverFiles = filesLoadingServerCode(scriptsDir);
  assert.ok(serverFiles.length > 0, "found no scripts that load server code");

  assert.deepEqual(
    unprotectedFiles(serverFiles),
    [],
    "These scripts would use the real server/data folder. Make setup-data-dir.js their first import."
  );
});
