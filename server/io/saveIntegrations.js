import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import telegram from "../lib/telegram.js";

export default async ({ data }) => {
  // Clients never receive the token (see getIntegrations), so a missing one
  // keeps the stored token and an empty string clears it.
  const { hasToken: _hasToken, ...config } = data?.telegram || {};
  config.token ??= memory.db.telegram?.token;

  logger.processing(`Saving integrations configuration`);

  // Assign before the cleanup below can wait behind a connect, so a slow clear
  // cannot overwrite settings saved while it was waiting.
  memory.db.telegram = config;

  // If we're clearing telegram config, stop the bot
  if (!config.token || !config.chatId) {
    logger.info("Clearing Telegram configuration");
    await telegram.cleanup();
  }

  const saveResult = memory.saveDb();
  if (!saveResult) {
    logger.error("Failed to save integrations");
    return { error: "Failed to save integrations" };
  }

  // Only initialize telegram if we have both token and chatId
  if (config.token && config.chatId) {
    logger.info("Initializing Telegram with test message");
    const result = await telegram.init(true);
    logger.info("Telegram initialization result:", result);

    if (!result.success) {
      logger.error(`Telegram initialization failed: ${result.error}`);
      return { error: result.error };
    }
    logger.success("Telegram initialized successfully");
  } else if (config.token || config.chatId) {
    logger.info("Telegram is off until both token and chat ID are set");
    return {
      success: true,
      warning:
        "Saved. Telegram stays off until you enter both a bot token and a chat ID.",
    };
  } else {
    logger.info("Telegram configuration cleared");
  }

  return { success: true };
};
