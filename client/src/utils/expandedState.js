// Saved expanded/collapsed state of each collection, keyed by collection name
const STORAGE_KEY = "bitwatch_expanded_collections";

const readStored = () => {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored ? JSON.parse(stored) : {};
};

const writeStored = (expandedCollections) =>
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(expandedCollections));

export const getStoredExpandedState = (collectionName) =>
  readStored()[collectionName];

export const setStoredExpandedState = (collectionName, isExpanded) =>
  writeStored({ ...readStored(), [collectionName]: isExpanded });

export const removeStoredExpandedState = (collectionName) => {
  const expandedCollections = readStored();
  delete expandedCollections[collectionName];
  writeStored(expandedCollections);
};

export const pruneStoredExpandedState = (activeNames) => {
  const activeNameSet = new Set(activeNames);
  const expandedCollections = readStored();
  writeStored(
    Object.fromEntries(
      Object.entries(expandedCollections).filter(([name]) =>
        activeNameSet.has(name)
      )
    )
  );
};
