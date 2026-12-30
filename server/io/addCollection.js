import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import { hasPrivateKey, PRIVATE_KEY_ERROR } from "../lib/extendedKeyUtils.js";

export default async ({ data, io }) => {
  // This handler also accepts keys and descriptors in its payload
  const hasKeyOrDescriptor =
    (data.extendedKeys || []).some((key) => hasPrivateKey(key?.key)) ||
    (data.descriptors || []).some((desc) => hasPrivateKey(desc?.descriptor));
  if (hasKeyOrDescriptor) {
    logger.error("addCollection: refused a private key");
    return { error: PRIVATE_KEY_ERROR };
  }

  logger.info(`Adding collection: ${data.collectionName}`);

  if (memory.db.collections[data.collectionName]) {
    logger.error("Collection already exists");
    return { error: "Collection already exists" };
  }

  const saved = memory.commit(() => {
    memory.db.collections[data.collectionName] = {
      addresses: data.addresses || [],
      extendedKeys: data.extendedKeys || [],
      descriptors: data.descriptors || [],
    };
  });
  if (!saved) {
    logger.error("Failed to save collection");
    return { error: "Failed to save collection" };
  }

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
