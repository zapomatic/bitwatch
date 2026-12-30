import memory, { normalizeNotify } from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import {
  deriveExtendedKeyAddresses,
  deriveError,
} from "../lib/deriveExtendedKeyAddresses.js";
import { countsError, resolveCounts } from "../lib/derivationCounts.js";
import enqueue from "../lib/queue/enqueue.js";
import remove from "../lib/queue/remove.js";
import mempool from "../lib/mempool.js";
import reconcileDerivedAddresses from "../lib/reconcileDerivedAddresses.js";
import getDerivationCount from "../lib/getDerivationCount.js";
import findExtendedKeyConflict from "../lib/findExtendedKeyConflict.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";
import { findStoredIndex, trim, trimFields } from "../lib/trimFields.js";
import queue from "../lib/queue/index.js";

export default async ({ data: { originalName, ...request }, io }) => {
  const data = trimFields(request, ["name", "key", "derivationPath"]);
  if (hasPrivateKey(data.key)) {
    logger.error("editExtendedKey: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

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

  // Several entries can share a key, so find the entry by its name
  const keyIndex = findStoredIndex(
    collection.extendedKeys,
    "name",
    originalName ?? request.name
  );
  if (keyIndex === -1) {
    logger.error("editExtendedKey: Extended key not found");
    return { error: "Extended key not found" };
  }

  const existingKey = collection.extendedKeys[keyIndex];
  const derivationPath =
    data.derivationPath ?? trim(existingKey.derivationPath);
  const conflict = findExtendedKeyConflict(
    collection.extendedKeys.filter((_, i) => i !== keyIndex),
    { ...data, derivationPath }
  );
  if (conflict) {
    logger.error(conflict);
    return { error: conflict };
  }

  const counts = resolveCounts(data, existingKey);
  const invalid = countsError(counts);
  if (invalid) {
    logger.error(invalid);
    return { error: invalid };
  }

  const { skip, initialAddresses: count } = counts;
  const previousCount = existingKey.initialAddresses || 5;
  const sameSource =
    data.key === trim(existingKey.key) &&
    (derivationPath || "m/0") === (trim(existingKey.derivationPath) || "m/0");
  const sameDerivation = sameSource && skip === (existingKey.skip || 0);
  // Growing the range keeps every address beyond it. Any other change of the
  // counts keeps those the wallet's activity still needs.
  const grown = sameDerivation && count > previousCount;
  const keepUsed = sameSource && !grown;

  let derived;
  // Earlier versions could save a key without any addresses; those are derived here
  if (
    !sameDerivation ||
    count !== previousCount ||
    !existingKey.addresses.length
  ) {
    derived = deriveExtendedKeyAddresses({
      key: data.key,
      skip,
      startIndex: 0,
      count: keepUsed
        ? getDerivationCount({
            addresses: existingKey.addresses,
            count,
            skip,
            gapLimit: counts.gapLimit,
          })
        : count,
      derivationPath,
    });
    if (!derived) {
      logger.error("Failed to derive addresses");
      return { error: deriveError(data.key) };
    }
  }

  const previousMonitor = existingKey.monitor || memory.db.monitor;
  const monitor = data.monitor || previousMonitor;
  const updatedKey = {
    ...existingKey,
    ...data,
    // A request without a path keeps the stored one, trimmed
    ...(derivationPath !== undefined && { derivationPath }),
    ...counts,
    // Without notify in the request, the existing override stays
    ...("notify" in data && { notify: normalizeNotify(data.notify) }),
    monitor: { ...monitor },
    addresses: reconcileDerivedAddresses({
      existing: existingKey,
      name: data.name,
      previousMonitor,
      monitor,
      derived,
      keepTrailing: grown,
      keepUnindexed: keepUsed,
    }),
  };

  const saved = memory.commit(() => {
    collection.extendedKeys[keyIndex] = updatedKey;
  });
  if (!saved) {
    logger.error("Failed to save extended key changes");
    return { error: "Failed to save extended key changes" };
  }

  remove(
    existingKey.addresses.map(({ address }) => ({
      address,
      collectionName: data.collectionName,
      extendedKeyName: existingKey.name,
    })),
    { emit: false }
  );

  // Enqueue addresses for balance checking
  enqueue(
    {
      collectionName: data.collectionName,
      extendedKeyName: data.name,
    },
    { emit: false }
  );
  mempool.updateTrackedAddresses();

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
