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
  const active = new Set(activeNames);
  const expanded = readStored();
  for (const name of Object.keys(expanded)) {
    if (!active.has(name)) delete expanded[name];
  }
  writeStored(expanded);
};
