import { trim } from "./trimFields.js";

// Paths that differ only in case, padding or hardened notation derive the same addresses
const normalizePath = (path) =>
  (path || "m/0").trim().toLowerCase().replaceAll("h", "'");

// Names identify entries in a collection; one key may repeat with another path
export default (others, { name, key, derivationPath }) => {
  if (others.some((k) => trim(k.name) === name)) {
    return "Another extended key with this name already exists";
  }
  const sameAddresses = others.find(
    (k) =>
      trim(k.key) === key &&
      normalizePath(k.derivationPath) === normalizePath(derivationPath)
  );
  if (sameAddresses) {
    return `This extended key and derivation path are already added as "${sameAddresses.name}"`;
  }
  return null;
};
