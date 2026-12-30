import queue, { locationKey } from "./index.js";
import logger from "../logger.js";

// The caller sends the state update, once its whole change is made
export default (addresses) => {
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
  }
};
