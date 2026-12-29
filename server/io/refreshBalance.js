import enqueue from "../lib/queue/enqueue.js";
import logger from "../lib/logger.js";
import memory from "../lib/memory.js";

export default async ({ data }) => {
  if (data.collectionName && !memory.db.collections[data.collectionName]) {
    return { error: `Collection not found: ${data.collectionName}` };
  }

  logger.debug(
    `refreshBalance: ${data.collectionName}/${
      data.descriptorName || data.extendedKeyName || "root"
    }/${data.address}`
  );
  enqueue(data);
  return { success: true };
};
