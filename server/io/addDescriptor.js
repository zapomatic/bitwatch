import memory from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import { deriveAddresses, descriptorError } from "../lib/descriptors.js";
import { descriptorExtractPaths } from "../lib/descriptorExtractPaths.js";
import enqueue from "../lib/queue/enqueue.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";

export default async ({ data, io }) => {
  if (hasPrivateKey(data.descriptor)) {
    logger.error("addDescriptor: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

  logger.info(
    `Adding descriptor ${data.collectionName}/${data.name}, gap: ${data.gapLimit}, skip: ${data.skip}, initial: ${
      data.initialAddresses
    }, monitor:${getMonitorLog(data.monitor)}`
  );

  if (!data.collectionName || !data.name || !data.descriptor) {
    logger.error("Missing required fields");
    return { error: "Missing required fields" };
  }

  // Check if descriptor already exists
  if (
    memory.db.collections[data.collectionName]?.descriptors?.some(
      (d) => d.name === data.name || d.descriptor === data.descriptor
    )
  ) {
    logger.error("Descriptor with this name or key already exists");
    return { error: "Descriptor with this name or key already exists" };
  }

  // Get all addresses in one batch
  const allAddressesResult = await deriveAddresses(
    data.descriptor,
    0,
    data.initialAddresses || 5,
    data.skip || 0
  );

  // A fault in the descriptor itself is reported as such. An empty batch (a count
  // below one) derives nothing, so it has not shown the descriptor to be valid.
  const invalid =
    (!allAddressesResult.success || !allAddressesResult.data.length) &&
    descriptorError(data.descriptor);
  if (invalid) {
    logger.error(invalid);
    return { error: invalid };
  }

  if (!allAddressesResult.success) {
    logger.error(`Failed to derive addresses: ${allAddressesResult.error}`);
    return { error: allAddressesResult.error };
  }

  // Create descriptor object
  const desc = {
    name: data.name,
    descriptor: data.descriptor,
    derivationPath: descriptorExtractPaths(data.descriptor),
    gapLimit: data.gapLimit || 2,
    skip: data.skip || 0,
    initialAddresses: data.initialAddresses || 5,
    monitor: { ...data.monitor },
    notify: data.notify?.chatId ? { chatId: data.notify.chatId } : undefined,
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
      monitor: { ...data.monitor },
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
  enqueue({
    collectionName: data.collectionName,
    descriptorName: data.name,
  });

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
