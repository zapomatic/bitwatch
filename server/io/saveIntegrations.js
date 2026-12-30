import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import telegram from "../lib/telegram.js";

// Configs whose save failed, mapped to the config each one replaced
const failedSaves = new WeakMap();

// Saves overlap, so the config replaced by a failed one may have failed as well.
// A newer config that has not failed is left alone.
const rollBack = (config, previous) => {
  failedSaves.set(config, previous);
  while (failedSaves.has(memory.db.telegram)) {
    memory.db.telegram = failedSaves.get(memory.db.telegram);
  }
  if (memory.db.telegram === undefined) delete memory.db.telegram;
};

// Clients never see the token, so every reply says whether one is stored now
const reply = (result) => ({
  ...result,
  hasToken: Boolean(memory.db.telegram?.token),
});

export default async ({ data }) => {
  // Clients never receive the token (see getIntegrations), so a missing one
  // keeps the stored token and an empty string clears it.
  const { hasToken: _hasToken, ...config } = data?.telegram || {};
  config.token ??= memory.db.telegram?.token;
  for (const field of ["token", "chatId"]) {
    if (typeof config[field] === "string") config[field] = config[field].trim();
  }

  logger.processing(`Saving integrations configuration`);

  // Assign before the cleanup below can wait behind a connect, so a slow clear
  // cannot overwrite settings saved while it was waiting.
  const previous = memory.db.telegram;
  memory.db.telegram = config;
  const stopsBot = !config.token || !config.chatId;

  let saved = false;
  try {
    // If we're clearing telegram config, stop the bot
    if (stopsBot) {
      logger.info("Clearing Telegram configuration");
      await telegram.cleanup();
    }
    saved = memory.saveDb();
  } finally {
    if (!saved) rollBack(config, previous);
  }

  if (!saved) {
    logger.error("Failed to save integrations");
    // A failed clear has already stopped the bot that the kept settings need
    if (stopsBot && memory.db.telegram?.token && memory.db.telegram?.chatId) {
      await telegram.init();
    }
    return reply({ error: "Failed to save integrations" });
  }

  // Only initialize telegram if we have both token and chatId
  if (config.token && config.chatId) {
    logger.info("Initializing Telegram with test message");
    const result = await telegram.init(true);
    logger.info("Telegram initialization result:", result);

    if (!result.success) {
      logger.error(`Telegram initialization failed: ${result.error}`);
      return reply({ error: result.error });
    }
    logger.success("Telegram initialized successfully");
  } else if (config.token || config.chatId) {
    logger.info("Telegram is off until both token and chat ID are set");
    return reply({
      success: true,
      warning:
        "Saved. Telegram stays off until you enter both a bot token and a chat ID.",
    });
  } else {
    logger.info("Telegram configuration cleared");
  }

  return reply({ success: true });
};
