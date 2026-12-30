import {
  hasStoredValue,
  readStoredJson,
  writeStoredJson,
} from "./storage.js";

// Saved expanded/collapsed state of each collection, keyed by collection name
const STORAGE_KEY = "bitwatch_expanded_collections";

const isRecord = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);

const readStored = () => {
  const stored = readStoredJson(STORAGE_KEY);
  return isRecord(stored) ? stored : {};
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

// Runs on every server update, so it writes only to drop a name or to replace an
// unusable value
export const pruneStoredExpandedState = (activeNames) => {
  if (!hasStoredValue(STORAGE_KEY)) return;
  const stored = readStoredJson(STORAGE_KEY);
  const entries = isRecord(stored) ? Object.entries(stored) : [];
  const activeNameSet = new Set(activeNames);
  const kept = entries.filter(([name]) => activeNameSet.has(name));
  if (!isRecord(stored) || kept.length < entries.length) {
    writeStored(Object.fromEntries(kept));
  }
};
