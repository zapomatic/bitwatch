import memory from "../lib/memory.js";
import logger, { getMonitorLog, maskKey } from "../lib/logger.js";
import {
  deriveExtendedKeyAddresses,
  DERIVE_ERROR,
} from "../lib/deriveExtendedKeyAddresses.js";
import findExtendedKeyConflict from "../lib/findExtendedKeyConflict.js";
import enqueue from "../lib/queue/enqueue.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";

export default async ({ data, io }) => {
  // Refuse before anything is logged, stored or sent to other clients
  if (hasPrivateKey(data.key)) {
    logger.error("addExtendedKey: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

  // Validate required fields
  const requiredFields = ["collectionName", "name", "key", "derivationPath"];
  const missingFields = requiredFields.filter((field) => !data[field]);

  if (missingFields.length > 0) {
    logger.error(`Missing required fields: ${missingFields.join(", ")}`);
    return { error: `Missing required fields: ${missingFields.join(", ")}` };
  }

  logger.info(
    `Adding extended key ${data.collectionName}/${data.name} as ${maskKey(
      data.key
    )}, path: ${data.derivationPath}, gap: ${data.gapLimit}, skip: ${
      data.skip
    }, initial: ${data.initialAddresses}, ${getMonitorLog(data.monitor)}`
  );

  // Create collection if it doesn't exist
  if (!memory.db.collections[data.collectionName]) {
    memory.db.collections[data.collectionName] = {
      addresses: [],
      extendedKeys: [],
      descriptors: [],
    };
  }

  // Check if extended key already exists
  const collection = memory.db.collections[data.collectionName];
  if (!collection.extendedKeys) {
    collection.extendedKeys = [];
  }
  const conflict = findExtendedKeyConflict(collection.extendedKeys, data);
  if (conflict) {
    logger.error(conflict);
    return { error: conflict };
  }

  // Set default values if not provided
  const key = {
    ...data,
    addresses: [],
    // Use provided monitor settings or get from database
    monitor: { ...data.monitor },
  };

  // Derive initial addresses
  const addresses = await deriveExtendedKeyAddresses({
    key: key.key,
    skip: key.skip,
    startIndex: 0,
    count: key.initialAddresses,
    derivationPath: key.derivationPath,
  });

  if (!addresses) {
    logger.error("Failed to derive addresses");
    return { error: DERIVE_ERROR };
  }

  // Add monitor settings to each address
  key.addresses = addresses.map((address) => ({
    ...address,
    name: `${key.name} ${address.index}`,
    index: address.index,
    expect: {
      chain_in: 0,
      chain_out: 0,
      mempool_in: 0,
      mempool_out: 0,
    },
    monitor: {
      ...key.monitor,
    },
  }));

  // Add extended key to collection
  collection.extendedKeys.push(key);

  // Enqueue addresses for balance checking
  enqueue({
    collectionName: data.collectionName,
    extendedKeyName: data.name,
  });

  const saveResult = memory.saveDb();
  if (!saveResult) {
    logger.error("Failed to save extended key");
    return { error: "Failed to save extended key" };
  }

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
