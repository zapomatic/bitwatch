import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";

// Point the database at a temp directory before memory.js loads it
const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-integrations-"));
process.env.DATA_DIR = dataDir;
process.env.NODE_ENV = "test"; // telegram.init uses its stub bot
const { default: memory } = await import("../../server/lib/memory.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: getIntegrations } = await import(
  "../../server/io/getIntegrations.js"
);
const { default: saveIntegrations } = await import(
  "../../server/io/saveIntegrations.js"
);

const save = (config) => saveIntegrations({ data: { telegram: config } });
const stored = () => JSON.parse(readFileSync(memory.dbFile, "utf8")).telegram;

beforeEach(() => {
  memory.db.telegram = { token: "123:secret", chatId: "1" };
});
afterEach(() => telegram.cleanup());
after(() => rmSync(dataDir, { recursive: true, force: true }));

test("getIntegrations never returns the token", async () => {
  assert.deepEqual(await getIntegrations(), {
    telegram: { chatId: "1", hasToken: true },
  });

  memory.db.telegram = undefined;
  assert.deepEqual(await getIntegrations(), { telegram: { hasToken: false } });
});

test("saving without a token keeps it and does not store hasToken", async () => {
  const result = await save({
    chatId: "2",
    linkTarget: "none",
    hasToken: true,
  });

  assert.deepEqual(result, { success: true, hasToken: true });
  assert.deepEqual(stored(), {
    chatId: "2",
    linkTarget: "none",
    token: "123:secret",
  });
});

test("a new token replaces the saved one and an empty one removes it", async () => {
  await save({ token: "456:new", chatId: "1" });
  assert.equal(stored().token, "456:new");

  const cleared = await save({ token: "", chatId: "1", hasToken: true });

  assert.match(cleared.warning, /Telegram stays off/);
  assert.equal(cleared.hasToken, false);
  assert.equal(stored().token, "");
  assert.equal((await getIntegrations()).telegram.hasToken, false);
});

test("saving trims the token and chat ID, and blank counts as empty", async () => {
  await save({ token: " 456:new\n", chatId: " 2 " });
  assert.deepEqual(stored(), { token: "456:new", chatId: "2" });

  const cleared = await save({ token: "  ", chatId: " 2 " });
  assert.match(cleared.warning, /Telegram stays off/);
  assert.equal(cleared.hasToken, false);
  assert.deepEqual(stored(), { token: "", chatId: "2" });
});

test("a failed save reports the token that was kept, not the submitted one", async (t) => {
  t.mock.method(memory, "saveDb", () => false);
  t.mock.method(telegram, "init", async () => ({ success: true }));

  for (const token of ["", "456:new"]) {
    const result = await save({ token, chatId: "1" });
    assert.ok(result.error);
    assert.equal(result.hasToken, true);
  }

  memory.db.telegram = undefined;
  const result = await save({ token: "456:new", chatId: "1" });
  assert.ok(result.error);
  assert.equal(result.hasToken, false);
});

test("a token stays saved when Telegram fails to start", async (t) => {
  t.mock.method(telegram, "init", async () => ({
    success: false,
    error: "refused",
  }));

  assert.deepEqual(await save({ token: "456:new", chatId: "1" }), {
    error: "refused",
    hasToken: true,
  });
});

test("the reply reflects a clear that landed while Telegram was starting", async (t) => {
  t.mock.method(telegram, "init", async () => {
    await save({ token: "", chatId: "1" });
    return { success: true };
  });

  assert.deepEqual(await save({ token: "456:new", chatId: "1" }), {
    success: true,
    hasToken: false,
  });
});
