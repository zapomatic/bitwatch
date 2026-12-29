import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, URL, URLSearchParams } from "node:url";
import { WebSocketServer } from "ws";

// Runs the real server (no NODE_ENV=test) against a fake mempool API and a fake
// Telegram API, on a temporary database.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-monitoring-"));
const dbFile = path.join(dataDir, "db.json");
const received = {}; // address -> sats
const sent = []; // messages the bot sent
const documents = []; // upload bodies
const updates = []; // commands waiting for the bot
let polls = 0;
let botPolls = 0;
let updateId = 1;
let bitwatch;
let log = "";

const reply = (res, body) => res.end(JSON.stringify(body));
const mempool = http.createServer((req, res) => {
  polls++;
  const sats = received[req.url.split("/").pop()] || 0;
  const none = { funded_txo_sum: 0, spent_txo_sum: 0 };
  reply(res, {
    chain_stats: { ...none, funded_txo_sum: sats },
    mempool_stats: none,
  });
});
const telegram = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const method = req.url.split("?")[0].split("/").pop();
  if (method === "sendMessage") {
    sent.push(Object.fromEntries(new URLSearchParams(body)));
  }
  if (method === "sendDocument") documents.push(req.url + body);
  if (method === "getUpdates") {
    botPolls++;
    await new Promise((r) => setTimeout(r, 40));
    return reply(res, { ok: true, result: updates.splice(0) });
  }
  reply(res, { ok: true, result: { id: 1, message_id: 1 } });
});

const until = async (what, check) => {
  const deadline = Date.now() + 10000;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}\n${log.slice(-4000)}`);
    }
    await new Promise((r) => setTimeout(r, 20));
  }
};
const pollRounds = (n) => {
  const target = polls + n * 4; // four watched addresses
  return until(`${n} polling rounds`, () => polls >= target);
};
const alerts = (name) =>
  sent.filter((m) => m.text.includes(`/address/addr-${name}`));
const chats = (name) => alerts(name).map((m) => m.chat_id);
const allAlerts = () =>
  ["vault", "partner", "quiet", "wallet"].flatMap(alerts).length;
const accepted = (collection, name) => {
  try {
    const { collections } = JSON.parse(fs.readFileSync(dbFile, "utf8"));
    return collections[collection].addresses.find((a) => a.name === name).expect
      .chain_in;
  } catch {
    return undefined; // the file is being rewritten
  }
};
const say = (chatId, text) => {
  const id = updateId++;
  updates.push({
    update_id: id,
    message: { message_id: id, chat: { id: chatId }, text },
  });
};

// The child gets only what it needs: no inherited proxy, data directory or API
const start = (env) => {
  bitwatch = spawn(
    process.execPath,
    [
      "--import",
      new URL("./loopbackOnly.js", import.meta.url).href,
      fileURLToPath(new URL("../../server/index.js", import.meta.url)),
    ],
    { env: { PATH: process.env.PATH, PORT: "0", DATA_DIR: dataDir, ...env } }
  );
  for (const stream of [bitwatch.stdout, bitwatch.stderr]) {
    stream.on("data", (d) => (log += d));
  }
};
const startWithFakeTelegram = async () => {
  const target = botPolls + 1;
  start({
    TELEGRAM_API_URL: `http://127.0.0.1:${telegram.address().port}`,
  });
  await until("the bot to poll", () => botPolls >= target);
};
const stop = async () => {
  if (!bitwatch || bitwatch.exitCode !== null || bitwatch.signalCode) return;
  const exited = new Promise((resolve) => bitwatch.once("exit", resolve));
  bitwatch.kill();
  await exited;
};

before(async () => {
  for (const server of [mempool, telegram]) {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
  }
  new WebSocketServer({ server: mempool }).on("connection", (ws) =>
    ws.send('{"mempoolInfo":{}}')
  );
  const monitor = (value) => ({
    chain_in: value,
    chain_out: value,
    mempool_in: value,
    mempool_out: value,
  });
  const address = (name, extra) => ({
    address: `addr-${name}`,
    name,
    expect: monitor(0),
    monitor: monitor("alert"),
    ...extra,
  });
  const collection = (addresses, extra) => ({
    addresses,
    extendedKeys: [],
    descriptors: [],
    ...extra,
  });
  fs.writeFileSync(
    dbFile,
    JSON.stringify({
      api: `http://127.0.0.1:${mempool.address().port}`,
      apiDelay: 40,
      apiParallelLimit: 5,
      monitor: monitor("alert"),
      telegram: { token: "1:test", chatId: "100" },
      collections: {
        Cold: collection(
          [
            address("vault"),
            address("partner", { notify: { chatId: "300" } }),
            address("quiet", { monitor: monitor("auto-accept") }),
          ],
          { notify: { chatId: "200" } }
        ),
        Hot: collection([address("wallet")]),
      },
    })
  );
  await startWithFakeTelegram();
});

after(async () => {
  await stop();
  for (const server of [mempool, telegram]) {
    server.closeAllConnections();
    server.close();
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("a balance change is alerted once, to the chat set for that address", async () => {
  await pollRounds(2);
  assert.equal(allAlerts(), 0);
  Object.assign(received, {
    "addr-vault": 1000,
    "addr-partner": 2000,
    "addr-quiet": 3000,
    "addr-wallet": 4000,
  });
  await pollRounds(10);
  assert.deepEqual(chats("vault"), ["200"]); // the collection's chat
  assert.deepEqual(chats("partner"), ["300"]); // the address's own chat
  assert.deepEqual(chats("wallet"), ["100"]); // the main chat
});

test("auto-accept saves the new balance and sends nothing", async () => {
  await until("the saved balance", () => accepted("Cold", "quiet") === 3000);
  assert.deepEqual(chats("quiet"), []);
});

test("only the main chat can accept balances or download the backup", async () => {
  say(200, "/accept all"); // an alert-only chat
  say(999, "/backup"); // a stranger
  // Commands are handled in order, so this reply means both were dealt with
  const before = sent.length;
  say(100, "/status");
  await until("the status reply", () =>
    sent.slice(before).some((m) => m.chat_id === "100")
  );
  await pollRounds(2);
  await until("a readable database", () => accepted("Cold", "vault") === 0);
  assert.equal(documents.length, 0);

  say(100, "/accept all");
  say(100, "/backup");
  await until(
    "the accepted balance",
    () => accepted("Cold", "vault") === 1000
  );
  await until("the backup", () => documents.length > 0);
  assert.equal(documents.length, 1);
});

test("accepted balances survive a restart without a new alert", async () => {
  await stop();
  assert.equal(accepted("Hot", "wallet"), 4000);
  const alertsBefore = allAlerts();
  await startWithFakeTelegram();
  await pollRounds(5);
  assert.equal(allAlerts(), alertsBefore);
  assert.equal(accepted("Hot", "wallet"), 4000);
});

test("without TELEGRAM_API_URL the bot talks to Telegram", async () => {
  await stop();
  log = "";
  start();
  await until("a connection attempt", () =>
    log.includes("Blocked connection to api.telegram.org")
  );
});
