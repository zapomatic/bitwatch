import memory from "./memory.js";

// Every stored address record with where it lives, including copies of one
// address in several places
export default () =>
  Object.entries(memory.db.collections || {}).flatMap(
    ([collectionName, collection]) => {
      const rootAddresses = (collection.addresses || []).map((address) => ({
        collectionName,
        address,
      }));

      const extendedKeyAddresses = (collection.extendedKeys || []).flatMap(
        (extendedKey) =>
          (extendedKey.addresses || []).map((address) => ({
            collectionName,
            extendedKeyName: extendedKey.name,
            address,
          }))
      );

      const descriptorAddresses = (collection.descriptors || []).flatMap(
        (descriptor) =>
          (descriptor.addresses || []).map((address) => ({
            collectionName,
            descriptorName: descriptor.name,
            address,
          }))
      );

      return [
        ...rootAddresses,
        ...extendedKeyAddresses,
        ...descriptorAddresses,
      ];
    }
  );
