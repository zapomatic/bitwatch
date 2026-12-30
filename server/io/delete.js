import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import mempool from "../lib/mempool.js";
import listAddresses from "../lib/listAddresses.js";
import remove from "../lib/queue/remove.js";
import queue from "../lib/queue/index.js";

const listQueueRemovals = (scope) =>
  listAddresses(scope).map(({ address, ...location }) => ({
    ...location,
    address: address.address,
  }));

export default async ({ data, io }) => {
  const { address, collectionName, extendedKeyName, descriptorName } = data;

  if (!collectionName) {
    logger.error("Collection not specified");
    return { error: "Collection not specified" };
  }

  const targetCollection = memory.db.collections[collectionName];
  if (!targetCollection) {
    logger.error("delete: Collection not found");
    return { error: "Collection not found" };
  }

  // Track addresses to remove from queue
  let addressesToRemove = [];
  let deleteRecords;

  // Handle address deletion
  if (address) {
    // If it's an extended key address
    if (extendedKeyName) {
      const keyIndex = (targetCollection.extendedKeys || []).findIndex(
        (k) => k.name === extendedKeyName
      );
      if (keyIndex === -1) {
        logger.error("delete: Extended key not found");
        return { error: "Extended key not found" };
      }
      const addresses = targetCollection.extendedKeys[keyIndex].addresses || [];
      const addressIndex = addresses.findIndex((a) => a.address === address);
      if (addressIndex === -1) {
        logger.error("delete: Address not found in extended key");
        return { error: "Address not found in extended key" };
      }
      deleteRecords = () => addresses.splice(addressIndex, 1);
      addressesToRemove.push({
        address,
        collectionName,
        extendedKeyName,
        descriptorName: undefined,
      });
    } else if (descriptorName) {
      const descIndex = (targetCollection.descriptors || []).findIndex(
        (d) => d.name === descriptorName
      );
      if (descIndex === -1) {
        logger.error("delete: Descriptor not found");
        return { error: "Descriptor not found" };
      }
      const addresses = targetCollection.descriptors[descIndex].addresses || [];
      const addressIndex = addresses.findIndex((a) => a.address === address);
      if (addressIndex === -1) {
        logger.error("Address not found in descriptor");
        return { error: "Address not found in descriptor" };
      }
      deleteRecords = () => addresses.splice(addressIndex, 1);
      addressesToRemove.push({
        address,
        collectionName,
        extendedKeyName: undefined,
        descriptorName,
      });
    } else {
      const addresses = targetCollection.addresses || [];
      const addressIndex = addresses.findIndex((a) => a.address === address);
      if (addressIndex === -1) {
        logger.error("delete: Address not found");
        return { error: "Address not found" };
      }
      deleteRecords = () => addresses.splice(addressIndex, 1);
      addressesToRemove.push({
        address,
        collectionName,
        extendedKeyName: undefined,
        descriptorName: undefined,
      });
    }
  } else if (extendedKeyName) {
    const keyIndex = (targetCollection.extendedKeys || []).findIndex(
      (k) => k.name === extendedKeyName
    );
    if (keyIndex === -1) {
      logger.error("delete: Extended key not found");
      return { error: "Extended key not found" };
    }
    addressesToRemove = listQueueRemovals({ collectionName, extendedKeyName });
    deleteRecords = () => targetCollection.extendedKeys.splice(keyIndex, 1);
  } else if (descriptorName) {
    const descIndex = (targetCollection.descriptors || []).findIndex(
      (d) => d.name === descriptorName
    );
    if (descIndex === -1) {
      logger.error("delete: Descriptor not found");
      return { error: "Descriptor not found" };
    }
    addressesToRemove = listQueueRemovals({ collectionName, descriptorName });
    deleteRecords = () => targetCollection.descriptors.splice(descIndex, 1);
  } else {
    addressesToRemove = listQueueRemovals({ collectionName });
    deleteRecords = () => delete memory.db.collections[collectionName];
  }

  if (!memory.commit(deleteRecords)) {
    logger.error("Failed to save deletion");
    return { error: "Failed to save deletion" };
  }

  // Remove the deleted addresses from the queue
  if (addressesToRemove.length > 0) {
    remove(addressesToRemove, { emit: false });
  }
  mempool.updateTrackedAddresses();

  io.emit("updateState", {
    collections: memory.db.collections,
    queueLength: queue.items.length,
  });
  return { success: true };
};
