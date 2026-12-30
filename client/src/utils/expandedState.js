import { readStoredJson, writeStoredJson } from "./storage.js";

// Saved expanded/collapsed state of each collection, keyed by collection name
const STORAGE_KEY = "bitwatch_expanded_collections";

const readStored = () => {
  const stored = readStoredJson(STORAGE_KEY);
  return stored && typeof stored === "object" && !Array.isArray(stored)
    ? stored
    : {};
};

const writeStored = (expandedCollections) =>
  writeStoredJson(STORAGE_KEY, expandedCollections);

// undefined means no saved preference. The type check also covers names such as
// "constructor", which would otherwise find an inherited property.
export const getStoredExpandedState = (collectionName) => {
  const isExpanded = readStored()[collectionName];
  return typeof isExpanded === "boolean" ? isExpanded : undefined;
};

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
