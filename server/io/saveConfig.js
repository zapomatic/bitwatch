import memory, { toPositiveNumber } from "../lib/memory.js";
import mempool from "../lib/mempool.js";
import normalizeUrl from "../lib/normalizeUrl.js";
import logger, { getMonitorLog } from "../lib/logger.js";

const isHttpUrl = (value) => {
  // new URL("localhost:3006") succeeds, so the protocol must be checked too.
  const url = URL.parse(value);
  return !!url && ["http:", "https:"].includes(url.protocol);
};

export default async function saveConfig({ data, io }) {
  if (!normalizeUrl(data?.api)) {
    logger.error("API endpoint is required");
    return { error: "API endpoint is required" };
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

  const api = normalizeUrl(data.api);
  if (!isHttpUrl(api)) {
    return { error: "API endpoint must start with http:// or https://" };
  }
  const mempoolUI = normalizeUrl(data.mempoolUI);
  if (mempoolUI && !isHttpUrl(mempoolUI)) {
    return { error: "Mempool UI must start with http:// or https://" };
  }

  const apiChanged = api !== memory.db.api;

  logger.info(
    `Saving config ${api} at delay ${data.apiDelay}ms, parallel ${data.apiParallelLimit}, debug=${data.debugLogging}, mempoolUI=${mempoolUI || 'auto'}`
  );

  const saved = memory.commit(() => {
    memory.db.api = api;
    memory.db.mempoolUI = mempoolUI;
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
  });
  if (!saved) {
    logger.error("Failed to save config");
    return { error: "Failed to save config" };
  }

  if (apiChanged) {
    mempool.reconnect(io);
  }

  // Other open windows apply these settings from updateState
  const state = {
    api: memory.db.api,
    mempoolUI: memory.db.mempoolUI,
    monitor: memory.db.monitor,
  };
  // The queue sends no collection updates while there is nothing to poll
  if (data.updateAllAddresses && data.monitor) {
    state.collections = memory.db.collections;
  }
  io.emit("updateState", state);

  return { success: true };
}
