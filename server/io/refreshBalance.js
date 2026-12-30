import enqueue from "../lib/queue/enqueue.js";
import logger from "../lib/logger.js";
import memory from "../lib/memory.js";
import queue from "../lib/queue/index.js";
import emitState from "../lib/emitState.js";

const refreshAll = () => {
  const collectionNames = Object.keys(memory.db.collections);
  if (collectionNames.length === 0) return;

  logger.debug("refreshBalance: all collections");
  for (const collectionName of collectionNames) {
    enqueue({ collectionName }, { emit: false });
  }
  // Each update carries the entire database, so send one for all collections
  emitState({
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
};

export default async ({ data }) => {
  const { collectionName, address, extendedKeyName, descriptorName } = data;
  // Only a request that names nothing means everything
  if (
    [collectionName, address, extendedKeyName, descriptorName].every(
      (name) => name === undefined
    )
  ) {
    refreshAll();
    return { success: true };
  }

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
