import memory, { toPersistedCollections } from "../lib/memory.js";
import queue from "../lib/queue/index.js";
import logger from "../lib/logger.js";
import mempool from "../lib/mempool.js";
import repairTaprootAddresses from "../lib/repairTaprootAddresses.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";

const isObject = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isObjectList = (value) => Array.isArray(value) && value.every(isObject);
const isNonEmptyString = (value) => typeof value === "string" && value.length > 0;
// Every address, root or derived, needs these; a derived one also gets them from the app
const isValidAddress = (addr) =>
  isObject(addr) &&
  isNonEmptyString(addr.address) &&
  isNonEmptyString(addr.name) &&
  isObject(addr.expect);
const isAddressList = (value) => Array.isArray(value) && value.every(isValidAddress);

// Imported records as a restart would load them, not yet checked: a backup holds
// whatever was on screen when it was exported
const normalizeCollections = (collections) => {
  // The round trip drops unset keys and gives each record its own monitor
  const normalized = JSON.parse(
    JSON.stringify(toPersistedCollections(collections, memory.db.monitor))
  );
  for (const collection of Object.values(normalized)) {
    const sets = [
      collection,
      ...(collection.extendedKeys ?? []),
      ...(collection.descriptors ?? []),
    ];
    for (const address of sets.flatMap((set) => set.addresses)) {
      Object.assign(address, {
        actual: null,
        error: false,
        errorMessage: null,
      });
    }
  }
  return normalized;
};

export default async ({ data, io }) => {
  logger.info("Importing collections");

  if (!data.collections || typeof data.collections !== "object") {
    logger.error("Invalid collections data");
    return { error: "Invalid collections data" };
  }

  // Validate the structure of each collection
  for (const [name, collection] of Object.entries(data.collections)) {
    if (
      !isObject(collection) ||
      !Array.isArray(collection.addresses) ||
      [collection.extendedKeys, collection.descriptors].some(
        (list) => list != null && !isObjectList(list)
      )
    ) {
      logger.error(`Invalid collection structure for ${name}`);
      return { error: `Invalid collection structure for ${name}` };
    }

    // Validate each address in the collection
    for (const addr of collection.addresses) {
      if (!isValidAddress(addr)) {
        logger.error(`Invalid address structure in collection ${name}`);
        return { error: `Invalid address structure in collection ${name}` };
      }
    }

    // Validate extended keys if present
    if (collection.extendedKeys) {
      for (const extKey of collection.extendedKeys) {
        if (
          !isNonEmptyString(extKey.key) ||
          !isNonEmptyString(extKey.name) ||
          !isNonEmptyString(extKey.derivationPath) ||
          !isAddressList(extKey.addresses)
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
        if (
          !isNonEmptyString(desc.descriptor) ||
          !isNonEmptyString(desc.name) ||
          !isAddressList(desc.addresses)
        ) {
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
  const saved = memory.commit(() => {
    memory.db.collections = normalizeCollections(data.collections);
  });
  if (!saved) {
    logger.error("Failed to save imported collections");
    return { error: "Failed to save imported collections" };
  }

  queue.items.length = 0;
  mempool.updateTrackedAddresses();

  // Emit the updated state to all clients
  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
