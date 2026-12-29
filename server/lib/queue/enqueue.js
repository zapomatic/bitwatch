import queue from "./index.js";
import memory from "../memory.js";
import logger, { shortAddress } from "../logger.js";
import emitState from "../emitState.js";
import getAddressObj from "../getAddressObj.js";
import listAddresses from "../listAddresses.js";
const isSameItem = (a, b) =>
  a.address === b.address &&
  a.collectionName === b.collectionName &&
  a.extendedKeyName === b.extendedKeyName &&
  a.descriptorName === b.descriptorName &&
  // Compare testResponse objects if they exist
  ((!a.testResponse && !b.testResponse) ||
    (a.testResponse && b.testResponse && a.testResponse === b.testResponse));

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
  let addresses = [];
  if (address) {
    addresses = [{ ...baseData, address }];
  } else if (collectionName) {
    addresses = listAddresses({
      collectionName,
      extendedKeyName,
      descriptorName,
    }).map(({ address: record, ...location }) => ({
      ...baseData,
      ...location,
      address: record.address,
    }));
  }

  // Mark addresses as queued in collections memory
  addresses.forEach((addr) => {
    const found = getAddressObj(addr);
    if (found) {
      found.address.queued = true;
    } else {
      logger.error(`Address ${shortAddress(addr.address)} not found in collections memory`);
    }
  });

  if (first) {
    // Drop any copy already waiting, so that it is added again at the front
    queue.items = queue.items.filter(
      (item) => !addresses.some((addr) => isSameItem(item, addr))
    );
  }

  // Filter out duplicates before adding to queue
  const uniqueAddresses = addresses.filter((newAddr) => {
    // Check if there's already an identical item in the queue
    const isDuplicate = queue.items.some((item) => isSameItem(item, newAddr));

    if (isDuplicate) {
      logger.debug(
        `Skipping duplicate address ${newAddr.address} in queue (${
          newAddr.collectionName
        }/${newAddr.extendedKeyName || newAddr.descriptorName || "root"})`
      );
    }
    return !isDuplicate;
  });

  // Add only unique addresses to the queue
  queue.items[first ? "unshift" : "push"](...uniqueAddresses);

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
