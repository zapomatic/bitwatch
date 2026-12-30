import memory, { normalizeNotify } from "../lib/memory.js";
import logger, { getMonitorLog, maskKey } from "../lib/logger.js";
import {
  deriveExtendedKeyAddresses,
  deriveError,
} from "../lib/deriveExtendedKeyAddresses.js";
import { countsError, resolveCounts } from "../lib/derivationCounts.js";
import findExtendedKeyConflict from "../lib/findExtendedKeyConflict.js";
import enqueue from "../lib/queue/enqueue.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";
import { trimFields } from "../lib/trimFields.js";
import queue from "../lib/queue/index.js";

export default async ({ data: request, io }) => {
  const data = trimFields(request, ["name", "key", "derivationPath"]);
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

  const counts = resolveCounts(data);
  const monitor = data.monitor ?? memory.db.monitor;

  logger.info(
    `Adding extended key ${data.collectionName}/${data.name} as ${maskKey(
      data.key
    )}, path: ${data.derivationPath}, gap: ${counts.gapLimit}, skip: ${
      counts.skip
    }, initial: ${counts.initialAddresses}, ${getMonitorLog(monitor)}`
  );

  const invalid = countsError(counts);
  if (invalid) {
    logger.error(invalid);
    return { error: invalid };
  }

  // Check if extended key already exists
  const conflict = findExtendedKeyConflict(
    memory.db.collections[data.collectionName]?.extendedKeys || [],
    data
  );
  if (conflict) {
    logger.error(conflict);
    return { error: conflict };
  }

  const key = {
    ...data,
    ...counts,
    notify: normalizeNotify(data.notify),
    addresses: [],
    monitor: { ...monitor },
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
    return { error: deriveError(data.key) };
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

  const saved = memory.commit(() => {
    const collection = memory.ensureCollection(data.collectionName);
    collection.extendedKeys ||= [];
    collection.extendedKeys.push(key);
  });
  if (!saved) {
    logger.error("Failed to save extended key");
    return { error: "Failed to save extended key" };
  }

  // Enqueue addresses for balance checking
  enqueue(
    {
      collectionName: data.collectionName,
      extendedKeyName: data.name,
    },
    { emit: false }
  );

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
