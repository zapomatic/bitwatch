import memory from "../lib/memory.js";
import logger, { getMonitorLog } from "../lib/logger.js";
import mempool from "../lib/mempool.js";
import getAddressObj from "../lib/getAddressObj.js";

export default async ({ data, io }) => {
  // console.log(`editAddress: ${JSON.stringify(data)}`);
  const {
    collectionName,
    address,
    name,
    monitor,
    trackWebsocket,
    notify,
    extendedKeyName,
    descriptorName,
  } = data;
  logger.info(
    `editAddress: ${collectionName}/${
      extendedKeyName ? `/${extendedKeyName}` : ""
    }${
      descriptorName ? `/${descriptorName}` : ""
    }/${address} with ${getMonitorLog(
      monitor
    )}, trackWebsocket: ${trackWebsocket}`
  );

  if (!collectionName || !address) {
    logger.error("editAddress: Missing collection or address data");
    return { error: "Missing collection or address data" };
  }

  const targetCollection = memory.db.collections[collectionName];
  if (!targetCollection) {
    logger.error("editAddress: Collection not found");
    return { error: "Collection not found" };
  }

  const record = getAddressObj(data)?.address;
  if (!record) {
    logger.error("Address not found");
    return { error: "Address not found" };
  }

  const wasTracked = Boolean(record.trackWebsocket);
  logger.info(
    `Updating address: ${address}, old trackWebsocket: ${record.trackWebsocket}, new: ${trackWebsocket}`
  );
  Object.assign(record, {
    name,
    trackWebsocket,
    monitor,
    notify: notify?.chatId ? { chatId: notify.chatId } : undefined,
  });
  if (wasTracked !== Boolean(trackWebsocket)) {
    // Recompute from all records: the same address may be listed twice and
    // still be tracked by the other entry.
    mempool.updateTrackedAddresses();
  }

  const saveResult = memory.saveDb();
  if (!saveResult) {
    logger.error("Failed to save address changes");
    return { error: "Failed to save address changes" };
  }

  io.emit("updateState", { collections: memory.db.collections });
  return { success: true };
};
