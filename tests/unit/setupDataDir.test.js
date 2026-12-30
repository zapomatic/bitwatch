import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const unitDir = import.meta.dirname;
const setupFile = path.join(unitDir, "setup-data-dir.js");

// Any quoted path into server/, so that dynamic imports and servers started as
// child processes count as well as static imports.
const serverPath = /["'`](?:\.{1,2}\/)*server\//;
const firstImport = /^import\s+(?:[^"';]*\sfrom\s+)?["']([^"']+)["']/m;

test("unit test files that load server code import setup-data-dir.js first", () => {
  const serverFiles = fs
    .readdirSync(unitDir, { recursive: true })
    .filter((name) => name.endsWith(".js"))
    .map((name) => {
      const file = path.join(unitDir, name);
      return { name, file, source: fs.readFileSync(file, "utf8") };
    })
    .filter(({ source }) => serverPath.test(source));
  assert.ok(serverFiles.length > 0, "found no unit tests that load server code");

  const unprotected = serverFiles
    .filter(({ file, source }) => {
      const specifier = source.match(firstImport)?.[1] ?? "";
      return path.resolve(path.dirname(file), specifier) !== setupFile;
    })
    .map(({ name }) => name);
  assert.deepEqual(
    unprotected,
    [],
    "Run directly, these files would use the real server/data folder. Make setup-data-dir.js their first import."
  );
});
