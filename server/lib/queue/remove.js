import queue, { locationKey } from "./index.js";
import logger from "../logger.js";
import memory from "../memory.js";
import emitState from "../emitState.js";

export default (addresses, { emit = true } = {}) => {
  const initialLength = queue.items.length;
  const removed = new Set(addresses.map(locationKey));
  queue.items = queue.items.filter(
    (addrObj) => !removed.has(locationKey(addrObj))
  );
  const removedCount = initialLength - queue.items.length;
  if (removedCount > 0) {
    logger.debug(
      `Removed ${removedCount} items from queue. Queue size: ${queue.items.length}`
    );
    if (emit) {
      emitState({
        collections: memory.db.collections,
        queueLength: queue.items.length,
      });
    }
  }
};
