import queue, { locationKey } from "./index.js";
import memory from "../memory.js";
import logger, { shortAddress } from "../logger.js";
import emitState from "../emitState.js";
import getAddressObj from "../getAddressObj.js";
import listAddresses from "../listAddresses.js";

const logDuplicate = (item) =>
  logger.debug(
    `Skipping duplicate address ${item.address} in queue (${
      item.collectionName
    }/${item.extendedKeyName || item.descriptorName || "root"})`
  );

// Add addresses to the queue; `first` puts them ahead of everything waiting
export default (
  {
    address,
    collectionName,
    extendedKeyName,
    descriptorName,
    testResponse,
  },
  { first = false, emit = true } = {}
) => {
  const baseData = {
    collectionName,
    extendedKeyName,
    descriptorName,
    testResponse,
  };
  logger.debug(
    `Enqueuing address ${collectionName}/${
      extendedKeyName || descriptorName || "root"
    }/${address} to queue: ${queue.items.length}`
  );
  // This call's items, one per location
  const batch = new Map();
  if (address) {
    const item = { ...baseData, address };
    const found = getAddressObj(item);
    if (found) {
      found.address.queued = true;
    } else {
      logger.error(`Address ${shortAddress(address)} not found in collections memory`);
    }
    batch.set(locationKey(item), item);
  } else if (collectionName) {
    for (const { address: record, ...location } of listAddresses({
      collectionName,
      extendedKeyName,
      descriptorName,
    })) {
      const item = { ...baseData, ...location, address: record.address };
      const key = locationKey(item);
      if (batch.has(key)) {
        logDuplicate(item);
        continue;
      }
      // Only the first record at a location: it is the one run.js finds and clears
      record.queued = true;
      batch.set(key, item);
    }
  }

  // testResponse is compared by identity, so it cannot be part of the key.
  // Every item in the batch shares it, and all falsy values are equal.
  const response = testResponse || null;
  // The address check saves building a key for every unrelated waiting item
  const batchAddresses = new Set([...batch.values()].map((item) => item.address));
  const mayMatch = (item) =>
    batchAddresses.has(item.address) &&
    (item.testResponse || null) === response;

  if (first) {
    // Drop any copy already waiting, so that it is added again at the front
    queue.items = queue.items.filter(
      (item) => !(mayMatch(item) && batch.has(locationKey(item)))
    );
  }

  // Filter out duplicates before adding to queue
  const waiting = new Set(queue.items.filter(mayMatch).map(locationKey));
  const uniqueAddresses = [];
  for (const [key, item] of batch) {
    if (waiting.has(key)) {
      logDuplicate(item);
    } else {
      uniqueAddresses.push(item);
    }
  }

  // Add only unique addresses to the queue. Spreading them into push/unshift
  // would overflow the stack on a very large list.
  queue.items = first
    ? uniqueAddresses.concat(queue.items)
    : queue.items.concat(uniqueAddresses);

  // Emit updated queue status
  if (emit) {
    emitState({
      collections: memory.db.collections,
      queueLength: queue.items.length,
    });
  }
  logger.info(
    `enqueue: Added ${uniqueAddresses.length} address(es) to queue. Queue size: ${queue.items.length}`
  );
};
