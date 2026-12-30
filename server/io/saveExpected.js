import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import getAddressObj from "../lib/getAddressObj.js";

export default async ({ data, io }) => {
  logger.debug(
    `Saving expected state for ${data.collectionName}/${data.address}`
  );
  const collection = memory.db.collections[data.collectionName];
  if (!collection) {
    logger.error("saveExpected: Collection not found");
    return { error: "Collection not found" };
  }

  const record = getAddressObj(data)?.address;

  if (!record) {
    logger.error("saveExpected: Address not found");
    return { error: "Address not found" };
  }

  const saved = memory.commit(() => {
    // Update expect values while preserving the object structure
    // Use actual values if expect values aren't available
    record.expect = {
      chain_in: data.expect?.chain_in ?? data.actual?.chain_in ?? 0,
      chain_out: data.expect?.chain_out ?? data.actual?.chain_out ?? 0,
      mempool_in: data.expect?.mempool_in ?? data.actual?.mempool_in ?? 0,
      mempool_out: data.expect?.mempool_out ?? data.actual?.mempool_out ?? 0,
    };

    // Clear alerted state since user has acknowledged the current state
    record.alerted = {
      chain_in: false,
      chain_out: false,
      mempool_in: false,
      mempool_out: false,
    };
  });
  if (!saved) {
    logger.error("Failed to save expected balance");
    return { error: "Failed to save expected balance" };
  }

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
