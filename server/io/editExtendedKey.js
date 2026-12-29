import memory from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import {
  deriveExtendedKeyAddresses,
  DERIVE_ERROR,
} from "../lib/deriveExtendedKeyAddresses.js";
import enqueue from "../lib/queue/enqueue.js";
import mempool from "../lib/mempool.js";
import reconcileDerivedAddresses from "../lib/reconcileDerivedAddresses.js";

export default async ({ data, io }) => {
  logger.info(
    `editExtendedKey: ${data.collectionName}/${data.name}, path: ${
      data.derivationPath
    }, gap: ${data.gapLimit}, initialAddresses ${data.initialAddresses}, skip ${
      data.skip
    } with ${getMonitorLog(data.monitor || {})}`
  );
  if (!data.collectionName || !data.name || !data.key) {
    logger.error("editExtendedKey: Missing required fields");
    return { error: "Missing required fields" };
  }

  const collection = memory.db.collections[data.collectionName];
  if (!collection) {
    logger.error("editExtendedKey: Collection not found");
    return { error: "Collection not found" };
  }

  // Find extended key by its key string
  const keyIndex = collection.extendedKeys.findIndex((k) => k.key === data.key);
  if (keyIndex === -1) {
    logger.error("editExtendedKey: Extended key not found");
    return { error: "Extended key not found" };
  }

  // Check if another extended key with the same name exists (excluding the current one)
  const nameExists = collection.extendedKeys.some(
    (k, i) => i !== keyIndex && k.name === data.name
  );
  if (nameExists) {
    logger.error("Another extended key with this name already exists");
    return { error: "Another extended key with this name already exists" };
  }

  const existingKey = collection.extendedKeys[keyIndex];
  const derivationPath = data.derivationPath ?? existingKey.derivationPath;
  const skip = (data.skip ?? existingKey.skip) || 0;
  const count = (data.initialAddresses ?? existingKey.initialAddresses) || 5;
  const previousCount = existingKey.initialAddresses || 5;
  const sameDerivation =
    (derivationPath || "m/0") === (existingKey.derivationPath || "m/0") &&
    skip === (existingKey.skip || 0);

  let derived;
  if (!sameDerivation || count !== previousCount) {
    derived = deriveExtendedKeyAddresses({
      key: data.key,
      skip,
      startIndex: 0,
      count,
      derivationPath,
    });
    if (!derived) {
      logger.error("Failed to derive addresses");
      return { error: DERIVE_ERROR };
    }
  }

  const previousMonitor = existingKey.monitor || memory.db.monitor;
  const monitor = data.monitor || previousMonitor;
  collection.extendedKeys[keyIndex] = {
    ...existingKey,
    ...data,
    monitor: { ...monitor },
    addresses: reconcileDerivedAddresses({
      existing: existingKey,
      name: data.name,
      previousMonitor,
      monitor,
      derived,
      keepTrailing: sameDerivation && count > previousCount,
    }),
  };

  // Enqueue addresses for balance checking
  enqueue({
    collectionName: data.collectionName,
    extendedKeyName: data.name,
  });

  const saveResult = memory.saveDb();
  mempool.updateTrackedAddresses();
  if (!saveResult) {
    logger.error("Failed to save extended key changes");
    return { error: "Failed to save extended key changes" };
  }

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
