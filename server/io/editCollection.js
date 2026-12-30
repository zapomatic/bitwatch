import memory, { normalizeNotify } from "../lib/memory.js";
import queue, { activeItems } from "../lib/queue/index.js";
import logger from "../lib/logger.js";

export default async ({ data, io }) => {
  const { oldName, newName = oldName, notify } = data;
  const override = normalizeNotify(notify);
  logger.info(
    `editCollection ${oldName}${
      newName !== oldName ? ` -> ${newName}` : ""
    }${notify !== undefined ? ` (notification override ${override ? "set" : "cleared"})` : ""}`
  );

  if (!oldName) {
    logger.error("editCollection: Missing oldName");
    return { error: "Missing oldName" };
  }

  // Check if old collection exists
  if (!memory.db.collections[oldName]) {
    logger.error("editCollection: Collection not found");
    return { error: "Collection not found" };
  }

  if (newName !== oldName && memory.db.collections[newName]) {
    logger.error("editCollection: Collection with new name already exists");
    return { error: "Collection with new name already exists" };
  }

  const saved = memory.commit(() => {
    // Rename only when the name actually changes
    if (newName !== oldName) {
      memory.db.collections[newName] = memory.db.collections[oldName];
      delete memory.db.collections[oldName];
    }

    // Apply a notification chat ID override when provided (blank clears it)
    if (notify !== undefined) {
      const collection = memory.db.collections[newName];
      if (override) {
        collection.notify = override;
      } else {
        delete collection.notify;
      }
    }
  });
  if (!saved) {
    logger.error("Failed to save collection changes");
    return { error: "Failed to save collection changes" };
  }

  if (newName !== oldName) {
    for (const item of [...queue.items, ...activeItems]) {
      if (item.collectionName === oldName) item.collectionName = newName;
    }
  }

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
