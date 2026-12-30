import "./setup-data-dir.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import TelegramClient from "../../server/lib/telegramClient.js";

// Point the database at a scratch directory before memory.js loads it.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-backup-"));
process.env.DATA_DIR = dataDir;
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const { default: memory } = await import("../../server/lib/memory.js");
const { default: telegram } = await import("../../server/lib/telegram.js");
const { default: importCollections } = await import(
  "../../server/io/importCollections.js"
);

// Same fake key data as tests/unit/privateKeyRefusal.test.js (BIP32 test vector 1)
const XPRV =
  "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
const XPUB =
  "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";
const FINGERPRINT = "3442193e";

// Writes the database, starts the bot and returns the sent documents and replies.
// Each test gets its own mocks; the shared temp directory is removed once at the end.
const startBackupBot = async (t, db) => {
  fs.writeFileSync(memory.dbFile, JSON.stringify(db));
  memory.db = memory.loadDb();

  const commands = [];
  const sent = [];
  const replies = [];
  t.mock.method(TelegramClient.prototype, "getMe", async () => ({}));
  t.mock.method(TelegramClient.prototype, "startPolling", async () => {});
  t.mock.method(TelegramClient.prototype, "isPolling", () => false);
  t.mock.method(TelegramClient.prototype, "on", () => {});
  t.mock.method(TelegramClient.prototype, "onText", (pattern, callback) =>
    commands.push({ pattern, callback })
  );
  t.mock.method(TelegramClient.prototype, "sendMessage", async (...args) =>
    replies.push(args)
  );
  t.mock.method(TelegramClient.prototype, "sendDocument", async (...args) =>
    sent.push(args)
  );
  const originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(async () => {
    await telegram.cleanup();
    process.env.NODE_ENV = originalEnv;
  });

  await telegram.init();
  const backupCommand = commands.find((c) => c.pattern.test("/backup"));
  await backupCommand.callback({ chat: { id: 42 } }, ["/backup"]);
  return { sent, replies };
};

// A refused backup sends one explanation and no document, and never the key itself.
const assertRefused = ({ sent, replies }, key) => {
  assert.equal(sent.length, 0);
  assert.equal(replies.length, 1);
  const [chatId, text] = replies[0];
  assert.equal(chatId, 42);
  assert.match(text, /backup was not sent/);
  assert.match(text, /private key/);
  assert.match(text, /xpub/);
  assert.ok(!text.includes(key.trim().slice(0, 20)));
};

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
  const { sent } = await startBackupBot(t, {
    telegram: { token, chatId: "42" },
    collections,
  });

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

test("/backup refuses when an extended private key is stored", async (t) => {
  const collections = {
    Cold: {
      addresses: [],
      extendedKeys: [{ name: "Vault", key: XPRV, derivationPath: "m/0", addresses: [] }],
      descriptors: [],
    },
  };
  const bot = await startBackupBot(t, { telegram: { token: "123456:test-token", chatId: "42" }, collections });
  assertRefused(bot, XPRV);
});

test("/backup refuses when a descriptor holds a private key", async (t) => {
  const descriptor = `wpkh([${FINGERPRINT}/84h/0h/0h]${XPRV}/0/*)`;
  const collections = {
    Cold: {
      addresses: [],
      extendedKeys: [],
      descriptors: [{ name: "Desc", descriptor, addresses: [] }],
    },
  };
  const bot = await startBackupBot(t, { telegram: { token: "123456:test-token", chatId: "42" }, collections });
  assertRefused(bot, XPRV);
});

test("/backup refuses when a name holds a private key, even after a newline", async (t) => {
  // In JSON text the newline becomes "\n" before the key, which hides it from the pattern.
  const name = `\n${XPRV}`;
  const collections = {
    Cold: {
      addresses: [{ address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", name, expect: {} }],
      extendedKeys: [],
      descriptors: [],
    },
  };
  const bot = await startBackupBot(t, { telegram: { token: "123456:test-token", chatId: "42" }, collections });
  assertRefused(bot, XPRV);
});
