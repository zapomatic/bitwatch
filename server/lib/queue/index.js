// the in-memory queue reference

const queue = {
  items: [],
  lastProcessedTime: 0,
};

// Checks already taken off the waiting queue can still be renamed.
export const activeItems = new Set();

// Where an item's record lives. Names are user input, so the parts are encoded
// rather than joined, and a missing name stays different from a null one.
export const locationKey = ({
  collectionName,
  extendedKeyName,
  descriptorName,
  address,
}) =>
  JSON.stringify(
    [collectionName, extendedKeyName, descriptorName, address].map((part) =>
      part === undefined ? [] : [part]
    )
  );

export default queue;
