import memory, { normalizeNotify } from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import { deriveAddresses, descriptorError } from "../lib/descriptors.js";
import { countsError, resolveCounts } from "../lib/derivationCounts.js";
import enqueue from "../lib/queue/enqueue.js";
import remove from "../lib/queue/remove.js";
import mempool from "../lib/mempool.js";
import reconcileDerivedAddresses from "../lib/reconcileDerivedAddresses.js";
import getDerivationCount from "../lib/getDerivationCount.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";
import { findStoredIndex, trim, trimFields } from "../lib/trimFields.js";
import queue from "../lib/queue/index.js";

export default async ({ data: { originalName, ...request }, io }) => {
  const data = trimFields(request, ["name", "descriptor"]);
  if (hasPrivateKey(data.descriptor)) {
    logger.error("editDescriptor: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

  logger.info(
    `editDescriptor: ${data.collectionName}/${data.name}, gap ${
      data.gapLimit
    }, initialAddresses ${data.initialAddresses}, skip ${
      data.skip
    } with ${getMonitorLog(data.monitor || {})}`
  );
  if (!data.collectionName || !data.name || !data.descriptor) {
    logger.error("editDescriptor: Missing required fields");
    return { error: "Missing required fields" };
  }

  const collection = memory.db.collections[data.collectionName];
  if (!collection) {
    logger.error("editDescriptor: Collection not found");
    return { error: "Collection not found" };
  }

  const descriptorIndex =
    originalName != null
      ? findStoredIndex(collection.descriptors, "name", originalName)
      : findStoredIndex(collection.descriptors, "descriptor", request.descriptor);
  if (descriptorIndex === -1) {
    logger.error("editDescriptor: Descriptor not found");
    return { error: "Descriptor not found" };
  }

  const existingDescriptor = collection.descriptors[descriptorIndex];
  const otherDescriptors = collection.descriptors.filter(
    (_, index) => index !== descriptorIndex
  );
  if (otherDescriptors.some((d) => trim(d.name) === data.name)) {
    logger.error("Another descriptor with this name already exists");
    return { error: "Another descriptor with this name already exists" };
  }
  if (otherDescriptors.some((d) => trim(d.descriptor) === data.descriptor)) {
    logger.error("Another descriptor with this descriptor string already exists");
    return { error: "Another descriptor with this descriptor string already exists" };
  }

  const counts = resolveCounts(data, existingDescriptor);
  const invalidCounts = countsError(counts);
  const { skip, initialAddresses: count } = counts;
  const previousCount = existingDescriptor.initialAddresses || 5;
  const sameSource = data.descriptor === trim(existingDescriptor.descriptor);
  const sameDerivation = sameSource && skip === (existingDescriptor.skip || 0);
  // Growing the range keeps every address beyond it. Any other change of the
  // counts keeps those the wallet's activity still needs.
  const grown = sameDerivation && count > previousCount;
  const keepUsed = sameSource && !grown;

  let derived;
  // Earlier versions could save a descriptor without any addresses; those are
  // derived here
  if (
    invalidCounts ||
    !sameDerivation ||
    count !== previousCount ||
    !existingDescriptor.addresses.length
  ) {
    const result = invalidCounts
      ? { success: false, error: invalidCounts }
      : deriveAddresses(
          data.descriptor,
          0,
          keepUsed
            ? getDerivationCount({
                addresses: existingDescriptor.addresses,
                count,
                skip,
                gapLimit: counts.gapLimit,
              })
            : count,
          skip
        );
    if (!result.success) {
      // A fault in the descriptor itself is reported ahead of one in the counts
      const error = descriptorError(data.descriptor) ?? result.error;
      logger.error(error);
      return { error };
    }
    derived = result.data;
  }

  const previousMonitor = existingDescriptor.monitor || memory.db.monitor;
  const monitor = data.monitor || previousMonitor;
  const updatedDescriptor = {
    ...existingDescriptor,
    ...data,
    ...counts,
    // Without notify in the request, the existing override stays
    ...("notify" in data && { notify: normalizeNotify(data.notify) }),
    monitor: { ...monitor },
    addresses: reconcileDerivedAddresses({
      existing: existingDescriptor,
      name: data.name,
      previousMonitor,
      monitor,
      derived,
      keepTrailing: grown,
      keepUnindexed: keepUsed,
    }),
  };

  const saved = memory.commit(() => {
    collection.descriptors[descriptorIndex] = updatedDescriptor;
  });
  if (!saved) {
    logger.error("Failed to save descriptor changes");
    return { error: "Failed to save descriptor changes" };
  }

  remove(
    existingDescriptor.addresses.map(({ address }) => ({
      address,
      collectionName: data.collectionName,
      descriptorName: existingDescriptor.name,
    })),
    { emit: false }
  );

  // Enqueue addresses for balance checking
  enqueue(
    {
      collectionName: data.collectionName,
      descriptorName: data.name,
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
