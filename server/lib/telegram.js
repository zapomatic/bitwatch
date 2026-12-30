import fs from "fs";
import memory, { trimChatId } from "./memory.js";
import logger, { shortAddress } from "./logger.js";
import TelegramClient from "./telegramClient.js";
import { hasPrivateKey } from "./extendedKeyUtils.js";
import {
  acceptChanges,
  addAddressFromCommand,
  BALANCE_TYPES,
  escapeHtml,
  formatAddressLink,
  formatSats,
  getMessageOptions,
  getAddressMessage,
  getStatusMessage,
  getTelegramHelp,
  refreshAddress,
} from "./telegramActions.js";

let bot = null;
let isConnected = false;
let pendingReconnect = null;
let healthCheckInterval = null;
let reconnectionAttempts = 0;
const RECONNECT_BACKOFF = 5000;
const MAX_RECONNECT_DELAY = 60000;
let pending = Promise.resolve();

// Telegram allows one poller per token, so connects and cleanups run one at a
// time: an overlapping connect would leave a bot that nothing can stop. A task
// must not await serialize() itself, or it would wait on itself forever.
const serialize = (task) => (pending = pending.catch(() => {}).then(task));

const getGlobalChatId = () => trimChatId(memory.db.telegram?.chatId);

// Collect every chat ID that is allowed to receive notifications: the global
// default plus any per-collection / per-key / per-descriptor / per-address
// override. Used to recognize partners who DM the bot from their own chat.
const getConfiguredChatIds = () => {
  const ids = new Set();
  const add = (chatId) => {
    const id = trimChatId(chatId);
    if (id) ids.add(id);
  };
  add(getGlobalChatId());
  for (const collection of Object.values(memory.db.collections || {})) {
    add(collection.notify?.chatId);
    for (const addr of collection.addresses || []) add(addr.notify?.chatId);
    for (const key of collection.extendedKeys || []) {
      add(key.notify?.chatId);
      for (const addr of key.addresses || []) add(addr.notify?.chatId);
    }
    for (const desc of collection.descriptors || []) {
      add(desc.notify?.chatId);
      for (const addr of desc.addresses || []) add(addr.notify?.chatId);
    }
  }
  return ids;
};

const cleanup = async ({ resetAttempts = true } = {}) => {
  clearTimeout(pendingReconnect?.timeout);
  pendingReconnect = null;
  clearInterval(healthCheckInterval);
  healthCheckInterval = null;
  isConnected = false;
  if (resetAttempts) reconnectionAttempts = 0;

  const previousBot = bot;
  bot = null;
  if (previousBot) {
    logger.info("Cleaning up Telegram bot instance");
    if (previousBot.isPolling()) {
      await previousBot.stopPolling();
    }
    // Confirm handled updates so a replacement bot does not run them again.
    try {
      await previousBot.confirmUpdates();
    } catch {
      logger.warning("Failed to confirm Telegram updates");
    }
  }
  return true;
};

const reconnect = () => {
  if (pendingReconnect) return;
  reconnectionAttempts++;
  const delay = Math.min(
    RECONNECT_BACKOFF * reconnectionAttempts,
    MAX_RECONNECT_DELAY
  );
  logger.info(`Attempting to reconnect in ${delay / 1000}s...`);
  const retry = { timeout: null };
  pendingReconnect = retry;
  retry.timeout = setTimeout(() => {
    retry.timeout = null;
    // A save or shutdown can cancel this retry while it waits for the queue.
    return serialize(() => {
      if (pendingReconnect !== retry) return;
      pendingReconnect = null;
      return connect(false);
    });
  }, delay);
};

const healthCheck = async () => {
  const currentBot = bot;
  if (!currentBot || !isConnected) return;

  try {
    await currentBot.getMe();
  } catch {
    if (bot !== currentBot) return;
    logger.error("Telegram health check failed");
    isConnected = false;
    reconnect();
  }
};

const connect = async (sendTestMessage) => {
  await cleanup({ resetAttempts: sendTestMessage });

  if (!memory.db.telegram?.token || !getGlobalChatId()) {
    logger.warning("Telegram not configured - missing token or chat ID");
    return { success: false, error: "Missing token or chat ID" };
  }

  logger.info(
    `Environment: ${
      process.env.NODE_ENV
    }, Bot exists: ${!!bot}, Token exists: ${!!memory.db.telegram.token}`
  );

  if (process.env.NODE_ENV === "test") {
    logger.info("Test mode: creating test bot instance");
    bot = {
      stopPolling: () => logger.info("Test bot: stopPolling called"),
      confirmUpdates: async () => {},
      isPolling: () => true,
      startPolling: () => logger.info("Test bot: startPolling called"),
      onText: (_pattern, _callback) =>
        logger.info("Test bot: onText handler registered"),
      on: (_event, _callback) =>
        logger.info(`Test bot: ${_event} handler registered`),
      sendMessage: (_chatId, _message, _options) => Promise.resolve(true),
      sendDocument: (_chatId, _document, _options) => Promise.resolve(true),
      getMe: () => Promise.resolve(true),
    };
    isConnected = true;
    reconnectionAttempts = 0;
    healthCheckInterval = setInterval(healthCheck, 30000);
    return { success: true };
  }

  let currentBot;
  try {
    logger.info("Creating new Telegram bot instance");
    currentBot = new TelegramClient(memory.db.telegram.token, {
      baseUrl: process.env.TELEGRAM_API_URL,
    });
    await currentBot.getMe();
  } catch (error) {
    logger.error("Failed to create or validate Telegram bot");
    // Only 401 and 404 mean the token cannot work on retry.
    const invalidToken = [401, 404].includes(error.response?.statusCode);
    const createError = invalidToken
      ? "Invalid Telegram token. Check the bot token from @BotFather."
      : "Couldn't reach Telegram. Check the server's connection, then save again.";
    if (!invalidToken) reconnect();
    return { success: false, error: createError };
  }
  logger.info("Bot token validated successfully");
  bot = currentBot;
  isConnected = true;
  reconnectionAttempts = 0;
  healthCheckInterval = setInterval(healthCheck, 30000);

  // Listener rejections are not handled by the bot library; catch so a failed
  // reply cannot crash the process.
  const reply = (chatId, message) =>
    currentBot
      .sendMessage(chatId, message, { parse_mode: "HTML" })
      .catch(() => logger.error("Telegram reply failed"));

  currentBot.onText(/^\/start(?:@\w+)?$/, async (msg) => {
    const chatId = msg.chat.id;
    const message = `👋 Welcome to Bitwatch!\n\nYour chat ID is: <code>${chatId}</code>\n\nTo receive notifications:\n1. Copy this chat ID\n2. Paste it on the Integrations page for the global chat ID, or on the Watch List for an override on a collection, extended key, descriptor, or address\n3. Click Save. The Integrations page sends a test message; a Watch List override does not\n\nCurrent status: ${
      getConfiguredChatIds().has(String(chatId))
        ? "✅ Configured"
        : "❌ Not configured"
    }`;
    await reply(chatId, message);
  });

  // Management commands (accept, add, backup...) act on the whole database, so
  // they are limited to the global chat ID. Per-collection/address override
  // chats only receive alerts.
  const isAdminChat = (msg) => String(msg.chat.id) === getGlobalChatId();

  const onAdminCommand = (name, handler) =>
    currentBot.onText(
      new RegExp(`^\\/${name}(?:@\\w+)?(?:\\s+(.+))?$`),
      (msg, match) =>
        // Listener rejections are not handled by the bot library; catch so a
        // failed send cannot crash the process.
        runAdminCommand(name, handler, msg, match).catch(async () => {
          logger.error(`Telegram /${name} failed`);
          try {
            await currentBot.sendMessage(
              msg.chat.id,
              `❌ /${name} failed. Check the Bitwatch server log.`
            );
          } catch {
            logger.error(`Telegram /${name} failure reply failed`);
          }
        })
    );

  const runAdminCommand = async (name, handler, msg, match) => {
    const chatId = msg.chat.id;
    if (!isAdminChat(msg)) {
      logger.warning(`🚫 Telegram /${name} rejected outside the main chat`);
      await currentBot.sendMessage(
        chatId,
        "❌ Commands are only available from the main Bitwatch chat ID.",
        { parse_mode: "HTML" }
      );
      return;
    }
    logger.telegram(`Telegram /${name} from the main chat`);
    const result = await handler(match?.[1]?.trim(), chatId);
    if (!result) return;
    await currentBot.sendMessage(
      chatId,
      result.error ? `❌ ${escapeHtml(result.error)}` : result.message,
      getMessageOptions()
    );
  };

  onAdminCommand("help", () => ({ message: getTelegramHelp() }));
  onAdminCommand("status", () => ({ message: getStatusMessage() }));
  onAdminCommand("address", (query) =>
    query
      ? getAddressMessage(query)
      : { error: "Usage: /address <name|address|path>" }
  );
  onAdminCommand("accept", acceptChanges);
  onAdminCommand("addaddress", addAddressFromCommand);
  onAdminCommand("refresh", (query) =>
    query
      ? refreshAddress(query)
      : { error: "Usage: /refresh <name|address|path>" }
  );
  onAdminCommand("backup", async (_query, chatId) => {
    // The main chat may be a group, so the bot token must not leave the server.
    const backup = JSON.parse(fs.readFileSync(memory.dbFile, "utf8"));
    delete backup.telegram?.token;
    const text = JSON.stringify(backup, null, 2);
    // Check each parsed string, not the JSON text: a value that starts with a newline
    // becomes "\n" in the text, which hides an xprv from the key pattern.
    let containsPrivateKey = false;
    JSON.parse(text, (key, value) => {
      containsPrivateKey ||= hasPrivateKey(key) || hasPrivateKey(value);
      return value;
    });
    if (containsPrivateKey) {
      return {
        error:
          "The backup was not sent because the database contains a private key. Replace that key with its public key (xpub) in Bitwatch, then run /backup again.",
      };
    }
    await currentBot.sendDocument(chatId, Buffer.from(text), {
      caption: "Bitwatch database backup. The bot token is not included.",
      filename: "bitwatch-backup.json",
    });
  });

  currentBot.on("message", async (msg) => {
    if (!msg.text || msg.text.startsWith("/")) return;
    const chatId = msg.chat.id;
    if (!getConfiguredChatIds().has(String(chatId))) {
      await reply(
        chatId,
        "❌ This chat is not configured to receive notifications.\nUse /start to get your chat ID and configure it in Bitwatch."
      );
    }
  });

  currentBot.on("polling_error", () => {
    if (bot !== currentBot) return;
    logger.error("Telegram polling failed");
    isConnected = false;
    // Abort immediately without waiting for the polling loop that emitted this event.
    currentBot.stopPolling().catch(() => {});
    reconnect();
  });

  // The polling promise runs until shutdown. Request errors arrive via the listener.
  currentBot
    .startPolling()
    .catch(() => logger.error("Failed to start Telegram polling"));

  if (sendTestMessage) {
    const success = await sendMessage(
      "✅ Bitwatch Telegram notifications configured successfully!\n\nYou will receive notifications here when address balances change."
    );
    if (success) {
      logger.success("Telegram bot initialized and test message sent");
      return { success: true };
    } else {
      logger.error("Failed to send test message");
      await cleanup();
      return {
        success: false,
        error:
          "Telegram couldn't message that chat. Open your bot, press Start, then save again.",
      };
    }
  } else {
    logger.success("Telegram bot initialized");
    return { success: true };
  }
};

const init = (sendTestMessage = false) =>
  serialize(() => connect(sendTestMessage));

const describeChat = (chatId) =>
  String(chatId) === getGlobalChatId()
    ? "main chat"
    : "override chat";

const sendMessage = async (message, chatId) => {
  const currentBot = bot;
  const targetChatId = chatId || getGlobalChatId();
  if (!currentBot || !isConnected || !targetChatId) {
    logger.warning("sendMessage called but bot not ready.");
    return false;
  }

  try {
    const result = await currentBot.sendMessage(
      targetChatId,
      message,
      getMessageOptions()
    );
    return !!result;
  } catch (error) {
    // Telegram answered 400/403 for this chat only (bot blocked, chat ID wrong).
    // The connection is fine, so keep the bot up for every other chat.
    const status =
      error.code === "ETELEGRAM" ? error.response?.statusCode : undefined;
    if (status === 400 || status === 403) {
      logger.error(
        `Telegram rejected message to ${describeChat(targetChatId)} (HTTP ${status})`
      );
      return false;
    }
    logger.error(
      `Failed to send Telegram message to ${describeChat(targetChatId)}`
    );
    if (bot === currentBot) {
      isConnected = false;
      reconnect();
    }
    return false;
  }
};

const notifyBalanceChange = async (
  address,
  changes,
  collection,
  name,
  chatId,
  parentName
) => {
  const targetChatId = chatId || getGlobalChatId();
  if (!bot || !isConnected || !targetChatId) {
    // Undelivered changes are retried at every check, so stay quiet for
    // users who never set Telegram up.
    logger[memory.db.telegram?.token ? "warning" : "debug"](
      `Balance changed for ${shortAddress(address)} but Telegram unavailable - ${
        !bot ? "bot not initialized" : "not connected or missing chat ID"
      }`
    );
    return false;
  }

  const changedTypes = BALANCE_TYPES.filter(([type]) => type in changes);
  const msg = changedTypes
    .map(([type, label]) => `${label}: ${formatSats(changes[type])}`)
    .join("\n");
  // Same path bot commands use: collection/extendedKeyOrDescriptor/name
  const itemPath = [collection, parentName, name].filter(Boolean).join("/");
  const message = `\n🔔 <b>Balance Change Detected</b>\n${escapeHtml(itemPath)} (${formatAddressLink(
    address
  )})\n${msg}\n`;

  logger.telegram(
    `Telegram alert ${changedTypes.map(([type]) => type).join(", ")} for ${shortAddress(address)} to ${describeChat(targetChatId)}`
  );
  logger.debug(`Telegram alert for ${itemPath} (${address}): ${msg}`);
  return await sendMessage(message, targetChatId);
};

export default {
  init,
  sendMessage,
  notifyBalanceChange,
  cleanup: () => serialize(cleanup),
};
