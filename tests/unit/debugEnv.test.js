import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

// Load the modules inside each test, after DEBUG is set, so that memory.js
// sees the environment the way a server started with DEBUG=1 does.
const loadModules = async () => ({
  memory: (await import("../../server/lib/memory.js")).default,
  logger: (await import("../../server/lib/logger.js")).default,
});

const captureLogs = (t) => {
  const lines = [];
  t.mock.method(console, "log", (...args) => lines.push(args.join(" ")));
  return lines;
};

test("DEBUG=1 enables debug output without being saved to db.json", async (t) => {
  const original = process.env.DEBUG;
  t.after(() => {
    if (original === undefined) delete process.env.DEBUG;
    else process.env.DEBUG = original;
  });
  process.env.DEBUG = "1";
  const { memory, logger } = await loadModules();
  const lines = captureLogs(t);

  logger.debug("debug line");
  assert.ok(
    lines.some((line) => line.includes("debug line")),
    "logger.debug should print while DEBUG is set"
  );

  assert.ok(!memory.db.debugLogging, "loadDb must not set debugLogging");
  assert.equal(memory.saveDb(), true);
  const saved = JSON.parse(fs.readFileSync(memory.dbFile, "utf8"));
  assert.ok(!saved.debugLogging, "db.json must not store debugLogging");
});

test("debug output stays off without DEBUG and debugLogging", async (t) => {
  const original = process.env.DEBUG;
  t.after(() => {
    if (original === undefined) delete process.env.DEBUG;
    else process.env.DEBUG = original;
  });
  delete process.env.DEBUG;
  const { memory, logger } = await loadModules();
  memory.db.debugLogging = false;
  const lines = captureLogs(t);

  logger.debug("hidden line");
  assert.deepEqual(lines, []);
});
