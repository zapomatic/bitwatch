import memory, { toPositiveNumber } from "../lib/memory.js";
import mempool from "../lib/mempool.js";
import logger, { getMonitorLog } from "../lib/logger.js";

export default async function saveConfig({ data, io }) {
  if (!data?.api) {
    logger.error("Missing required config fields");
    return { error: "Missing required config fields" };
  }
  const apiDelay = toPositiveNumber(data.apiDelay);
  const apiParallelLimit = toPositiveNumber(data.apiParallelLimit);
  if (apiDelay === undefined || apiParallelLimit === undefined) {
    logger.error(
      "Rejected config: API delay and parallel limit must be positive numbers"
    );
    return {
      error: "API delay and parallel requests must be positive numbers",
    };
  }

  // new URL("localhost:3006") succeeds, so the protocol must be checked too.
  const endpoint = URL.parse(data.api);
  if (!endpoint || !["http:", "https:"].includes(endpoint.protocol)) {
    return { error: "API endpoint must start with http:// or https://" };
  }

  const previousApi = memory.db.api;
  const apiChanged = data.api !== previousApi;

  logger.info(
    `Saving config ${data.api} at delay ${data.apiDelay}ms, parallel ${data.apiParallelLimit}, debug=${data.debugLogging}, mempoolUI=${data.mempoolUI || 'auto'}`
  );

  memory.db.api = data.api;
  memory.db.mempoolUI = data.mempoolUI;
  memory.db.apiDelay = apiDelay;
  memory.db.apiParallelLimit = apiParallelLimit;
  memory.db.debugLogging = data.debugLogging;
  memory.db.monitor = data.monitor;

  // Update all addresses if requested
  if (data.updateAllAddresses && data.monitor) {
    logger.info(
      `Updating all addresses with new monitor settings: ${getMonitorLog(
        data.monitor
      )}`
    );

    // Iterate through all collections
    Object.values(memory.db.collections || {}).forEach((collection) => {
      // Update single addresses
      (collection.addresses || []).forEach((address) => {
        address.monitor = { ...data.monitor };
      });

      // Update extended key defaults and their addresses
      (collection.extendedKeys || []).forEach((key) => {
        key.monitor = { ...data.monitor };
        (key.addresses || []).forEach((address) => {
          address.monitor = { ...data.monitor };
        });
      });

      // Update descriptor defaults and their addresses
      (collection.descriptors || []).forEach((descriptor) => {
        descriptor.monitor = { ...data.monitor };
        (descriptor.addresses || []).forEach((address) => {
          address.monitor = { ...data.monitor };
        });
      });
    });
  }

  try {
    if (!memory.saveDb()) {
      throw new Error("Database save failed");
    }
  } catch (error) {
    memory.db.api = previousApi;
    logger.error(`Failed to save config: ${error.message}`);
    return { error: "Failed to save config" };
  }

  if (apiChanged) {
    mempool.reconnect(io);
  }

  // The queue sends no updates while there is nothing to poll
  if (data.updateAllAddresses && data.monitor) {
    io.emit("updateState", { collections: memory.db.collections });
  }

  return { success: true };
}
