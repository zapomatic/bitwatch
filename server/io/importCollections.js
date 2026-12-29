import memory from "../lib/memory.js";
import queue from "../lib/queue/index.js";
import logger from "../lib/logger.js";
import mempool from "../lib/mempool.js";
import repairTaprootAddresses from "../lib/repairTaprootAddresses.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";

export default async ({ data, io }) => {
  logger.info("Importing collections");

  if (!data.collections || typeof data.collections !== "object") {
    logger.error("Invalid collections data");
    return { error: "Invalid collections data" };
  }

  // Validate the structure of each collection
  for (const [name, collection] of Object.entries(data.collections)) {
    if (!collection.addresses || !Array.isArray(collection.addresses)) {
      logger.error(`Invalid collection structure for ${name}`);
      return { error: `Invalid collection structure for ${name}` };
    }

    // Validate each address in the collection
    for (const addr of collection.addresses) {
      if (!addr.address || !addr.name || !addr.expect) {
        logger.error(`Invalid address structure in collection ${name}`);
        return { error: `Invalid address structure in collection ${name}` };
      }
    }

    // Validate extended keys if present
    if (collection.extendedKeys) {
      for (const extKey of collection.extendedKeys) {
        if (
          !extKey.key ||
          !extKey.name ||
          !extKey.derivationPath ||
          !extKey.addresses
        ) {
          logger.error(`Invalid extended key structure in collection ${name}`);
          return {
            error: `Invalid extended key structure in collection ${name}`,
          };
        }
        if (hasPrivateKey(extKey.key)) {
          logger.error(`Private key in extended key ${extKey.name} in collection ${name}`);
          return {
            error: `${PRIVATE_KEY_ERROR} (extended key "${extKey.name}" in collection "${name}")`,
          };
        }
      }
    }

    // Validate descriptors if present
    if (collection.descriptors) {
      for (const desc of collection.descriptors) {
        if (!desc.descriptor || !desc.name || !desc.addresses) {
          logger.error(`Invalid descriptor structure in collection ${name}`);
          return {
            error: `Invalid descriptor structure in collection ${name}`,
          };
        }
        if (hasPrivateKey(desc.descriptor)) {
          logger.error(`Private key in descriptor ${desc.name} in collection ${name}`);
          return {
            error: `${PRIVATE_KEY_ERROR} (descriptor "${desc.name}" in collection "${name}")`,
          };
        }
      }
    }
  }

  // A backup from an earlier version can hold wrong Taproot addresses
  repairTaprootAddresses(data.collections);

  // Replace the existing collections with the imported ones
  memory.db.collections = data.collections;
  queue.items.length = 0;

  // Save to disk
  const saveResult = memory.saveDb();
  if (!saveResult) {
    logger.error("Failed to save imported collections");
    return { error: "Failed to save imported collections" };
  }

  mempool.updateTrackedAddresses();

  // Emit the updated state to all clients
  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
