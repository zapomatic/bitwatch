import memory, { normalizeNotify } from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import { deriveAddresses, descriptorError } from "../lib/descriptors.js";
import { countsError, resolveCounts } from "../lib/derivationCounts.js";
import enqueue from "../lib/queue/enqueue.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";
import { trim, trimFields } from "../lib/trimFields.js";
import queue from "../lib/queue/index.js";

export default async ({ data: request, io }) => {
  const data = trimFields(request, ["name", "descriptor"]);
  if (hasPrivateKey(data.descriptor)) {
    logger.error("addDescriptor: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

  const counts = resolveCounts(data);
  const monitor = data.monitor ?? memory.db.monitor;

  logger.info(
    `Adding descriptor ${data.collectionName}/${data.name}, gap: ${counts.gapLimit}, skip: ${counts.skip}, initial: ${
      counts.initialAddresses
    }, monitor:${getMonitorLog(monitor)}`
  );

  if (!data.collectionName || !data.name || !data.descriptor) {
    logger.error("Missing required fields");
    return { error: "Missing required fields" };
  }

  // Check if descriptor already exists. Two branches of one xpub are separate
  // descriptors, so only a repeated name or descriptor string is a collision.
  const existing = memory.db.collections[data.collectionName]?.descriptors ?? [];
  if (existing.some((d) => trim(d.name) === data.name)) {
    logger.error("A descriptor with this name already exists");
    return { error: "A descriptor with this name already exists" };
  }
  if (existing.some((d) => trim(d.descriptor) === data.descriptor)) {
    logger.error("This descriptor already exists in this collection");
    return { error: "This descriptor already exists in this collection" };
  }

  // Get all addresses in one batch
  const invalidCounts = countsError(counts);
  const allAddressesResult = invalidCounts
    ? { success: false, error: invalidCounts }
    : deriveAddresses(data.descriptor, 0, counts.initialAddresses, counts.skip);

  if (!allAddressesResult.success) {
    // A fault in the descriptor itself is reported ahead of one in the counts
    const error = descriptorError(data.descriptor) ?? allAddressesResult.error;
    logger.error(error);
    return { error };
  }

  // Create descriptor object
  const desc = {
    name: data.name,
    descriptor: data.descriptor,
    ...counts,
    monitor: { ...monitor },
    notify: normalizeNotify(data.notify),
    addresses: allAddressesResult.data.map((addr) => ({
      address: addr.address,
      name: `${data.name} ${addr.index}`,
      index: addr.index,
      expect: {
        chain_in: 0,
        chain_out: 0,
        mempool_in: 0,
        mempool_out: 0,
      },
      monitor: { ...monitor },
      actual: null,
      error: false,
      errorMessage: null,
    })),
  };

  const saved = memory.commit(() => {
    const collection = memory.ensureCollection(data.collectionName);
    // upgrade old db versions
    collection.descriptors ||= [];
    collection.descriptors.push(desc);
  });
  if (!saved) {
    logger.error("Failed to save descriptor");
    return { error: "Failed to save descriptor" };
  }

  // Enqueue addresses for balance checking
  enqueue(
    {
      collectionName: data.collectionName,
      descriptorName: data.name,
    },
    { emit: false }
  );

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
