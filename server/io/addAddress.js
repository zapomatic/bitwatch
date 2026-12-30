import memory, { normalizeNotify } from "../lib/memory.js";
import logger, { getMonitorLog, shortAddress } from "../lib/logger.js";
import enqueue from "../lib/queue/enqueue.js";
import mempool from "../lib/mempool.js";
import { canonicalAddress, isAddress } from "../lib/bitcoin.js";
import queue from "../lib/queue/index.js";

export default async ({ data, io }) => {
  const input = typeof data.address === "string" ? data.address.trim() : "";
  const monitor = data.monitor || memory.db.monitor;
  logger.info(`Adding address ${shortAddress(input)}`);
  logger.debug(
    `Adding address ${data.collectionName}/${data.name}, ${
      input
    }, ${getMonitorLog(monitor)}, ${
      data.trackWebsocket ? "trackWebsocket" : "no trackWebsocket"
    }`
  );

  if (!isAddress(input)) {
    logger.error(`addAddress: Invalid Bitcoin address ${shortAddress(input)}`);
    return { error: "Not a valid Bitcoin address" };
  }

  // Rewritten only once valid, so mixed case is still refused
  const address = canonicalAddress(input);

  // Check if address already exists
  const existing = memory.db.collections[data.collectionName];
  if (existing?.addresses.some((addr) => canonicalAddress(addr.address) === address)) {
    logger.error(`addAddress: ${shortAddress(address)} already exists in this collection`);
    return { error: "Address already exists in this collection" };
  }

  const saved = memory.commit(() => {
    const collection = memory.ensureCollection(data.collectionName);
    collection.addresses.push({
      address,
      name: data.name,
      expect: {
        chain_in: data.expect?.chain_in || 0,
        chain_out: data.expect?.chain_out || 0,
        mempool_in: data.expect?.mempool_in || 0,
        mempool_out: data.expect?.mempool_out || 0,
      },
      monitor: { ...monitor },
      trackWebsocket: data.trackWebsocket || false,
      notify: normalizeNotify(data.notify),
      actual: null,
      error: false,
      errorMessage: null,
    });
  });
  if (!saved) {
    logger.error("addAddress: Failed to save address");
    return { error: "Failed to save address" };
  }

  enqueue(
    {
      collectionName: data.collectionName,
      address,
    },
    { emit: false }
  );

  if (data.trackWebsocket) {
    mempool.updateTrackedAddresses();
  }

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true, record: true };
};
