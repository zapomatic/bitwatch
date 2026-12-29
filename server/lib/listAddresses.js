import memory from "./memory.js";

const selectGroups = (groups, name) => {
  if (!name) return groups;
  // Queueing and deletion by name target the first matching group.
  const group = groups.find((item) => item.name === name);
  return group ? [group] : [];
};

// Within a collection, root addresses come first, then keys, then descriptors.
export default ({ collectionName, extendedKeyName, descriptorName } = {}) => {
  const collections = memory.db.collections || {};
  if (
    collectionName !== undefined &&
    !Object.hasOwn(collections, collectionName)
  ) {
    return [];
  }
  const entries =
    collectionName === undefined
      ? Object.entries(collections)
      : [[collectionName, collections[collectionName]]];

  return entries.flatMap(([name, collection]) => {
    const addresses = [];
    if (!extendedKeyName && !descriptorName) {
      for (const address of collection.addresses || []) {
        addresses.push({ collectionName: name, address });
      }
    }
    if (extendedKeyName || !descriptorName) {
      const keys = selectGroups(collection.extendedKeys || [], extendedKeyName);
      for (const key of keys) {
        for (const address of key.addresses || []) {
          addresses.push({
            collectionName: name,
            extendedKeyName: key.name,
            address,
          });
        }
      }
    }
    if (!extendedKeyName) {
      const descriptors = selectGroups(collection.descriptors || [], descriptorName);
      for (const descriptor of descriptors) {
        for (const address of descriptor.addresses || []) {
          addresses.push({
            collectionName: name,
            descriptorName: descriptor.name,
            address,
          });
        }
      }
    }
    return addresses;
  });
};
