import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import TelegramClient from "../../server/lib/telegramClient.js";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-backup-"));
process.env.DATA_DIR = dataDir;

const { default: memory } = await import("../../server/lib/memory.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: importCollections } = await import(
  "../../server/io/importCollections.js"
);

test("/backup sends the database without the bot token", async (t) => {
  const token = "123456:secret-bot-token";
  const collections = {
    Cold: {
      addresses: [
        {
          address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
          name: "Vault",
          expect: { chain_in: 0, chain_out: 0 },
        },
      ],
    },
  };
  fs.writeFileSync(
    memory.dbFile,
    JSON.stringify({ telegram: { token, chatId: "42" }, collections })
  );
  memory.db = memory.loadDb();

  const commands = [];
  const sent = [];
  t.mock.method(TelegramClient.prototype, "getMe", async () => ({}));
  t.mock.method(TelegramClient.prototype, "startPolling", async () => {});
  t.mock.method(TelegramClient.prototype, "isPolling", () => false);
  t.mock.method(TelegramClient.prototype, "on", () => {});
  t.mock.method(TelegramClient.prototype, "onText", (pattern, callback) =>
    commands.push({ pattern, callback })
  );
  t.mock.method(TelegramClient.prototype, "sendMessage", async () => {});
  t.mock.method(TelegramClient.prototype, "sendDocument", async (...args) =>
    sent.push(args)
  );
  const originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(async () => {
    await telegram.cleanup();
    process.env.NODE_ENV = originalEnv;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  await telegram.init();
  const backupCommand = commands.find((c) => c.pattern.test("/backup"));
  await backupCommand.callback({ chat: { id: 42 } }, ["/backup"]);

  assert.equal(sent.length, 1);
  const [chatId, document, fileOptions] = sent[0];
  assert.equal(chatId, 42);
  assert.equal(fileOptions.filename, "bitwatch-backup.json");
  const content = document.toString("utf8");
  assert.ok(!content.includes(token));
  const backup = JSON.parse(content);
  assert.deepEqual(backup.telegram, { chatId: "42" });

  // The backup restores every collection through Import.
  memory.db.collections = {};
  const result = await importCollections({ data: backup, io: { emit() {} } });
  assert.deepEqual(result, { success: true });
  const [vault] = collections.Cold.addresses;
  assert.deepEqual(memory.db.collections, {
    Cold: {
      addresses: [
        {
          ...vault,
          monitor: memory.db.monitor,
          actual: null,
          error: false,
          errorMessage: null,
        },
      ],
    },
  });
});
