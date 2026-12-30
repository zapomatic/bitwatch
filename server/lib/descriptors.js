import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import logger from "./logger.js";
import { convertExtendedKey, getKeyNetwork } from "./extendedKeyUtils.js";
import { scriptAddress } from "./scriptAddress.js";

const bip32 = BIP32Factory(ecc);

// Parse a key from a descriptor
export const parseKey = (key) => {
  // First try to match fingerprint format
  const fingerprintMatch = key.match(/^\[([0-9a-f]{8})\/.*\]([^/]+)(\/.*)?$/i);
  if (fingerprintMatch) {
    const [, fingerprint, keyPart, path = ""] = fingerprintMatch;
    logger.debug(`Matched fingerprint format: ${fingerprint}${path}`);
    return {
      success: true,
      fingerprint,
      key: keyPart,
      path,
    };
  }

  // Then try simple format
  const simpleMatch = key.match(/^([^/]+)(\/.*)?$/);
  if (simpleMatch) {
    const [, keyPart, path = ""] = simpleMatch;
    logger.debug(`Matched simple format with path: ${path}`);

    // Validate extended key format
    if (!keyPart.match(/^[xyz]pub/i)) {
      logger.error("Invalid key format");
      return {
        success: false,
        error: "Invalid key format",
      };
    }

    return {
      success: true,
      key: keyPart,
      path,
    };
  }

  logger.error("No valid key format found");
  return {
    success: false,
    error: "Invalid key format",
  };
};

// Parse a multisig descriptor
export const parseMultiSigDescriptor = (descriptor) => {
  // Remove whitespace and split into parts
  const parts = descriptor.replace(/\s+/g, "").split(",");
  if (parts.length < 3) {
    logger.error("Invalid descriptor format: too few parts");
    return {
      success: false,
      error: "Invalid descriptor format",
    };
  }

  // Parse threshold and total
  const thresholdMatch = parts[0].match(/^multi\((\d+)$/);
  if (!thresholdMatch) {
    logger.error("Invalid descriptor format: missing threshold");
    return {
      success: false,
      error: "Invalid descriptor format",
    };
  }

  const threshold = parseInt(thresholdMatch[1]);
  const total = parts.length - 2; // Subtract threshold and closing parenthesis

  if (threshold > total) {
    logger.error("Invalid descriptor: threshold exceeds total keys");
    return {
      success: false,
      error: "Invalid threshold",
    };
  }

  // Parse keys
  const keys = [];
  for (let i = 1; i < parts.length - 1; i++) {
    const keyResult = parseKey(parts[i]);
    if (!keyResult.success) {
      logger.error(`Invalid key at position ${i}: ${keyResult.error}`);
      return {
        success: false,
        error: keyResult.error,
      };
    }
    keys.push(keyResult);
  }

  // Convert all keys to xpub format
  const convertedKeys = keys.map((key) => {
    const convertedKey = convertExtendedKey(key.key);
    if (!convertedKey) {
      logger.error("Failed to convert key");
      return null;
    }
    return {
      ...key,
      key: convertedKey,
    };
  });

  if (convertedKeys.some((key) => key === null)) {
    return {
      success: false,
      error: "Failed to convert one or more keys",
    };
  }

  return {
    success: true,
    threshold,
    total,
    keys: convertedKeys,
  };
};

// Parse a single-key descriptor
export const parseSingleKeyDescriptor = (descriptor) => {
  // Remove whitespace
  const cleanDesc = descriptor.replace(/\s+/g, "");

  // Match pkh(), wpkh(), wsh(), sh(wpkh()), sh(wsh()), or tr() format with proper nesting
  const match = cleanDesc.match(
    /^(?:pkh|wpkh|wsh|sh\(wpkh|sh\(wsh|tr)\(([^)]+)\)(\))?$/
  );
  if (!match) {
    logger.error("Invalid single-key descriptor format");
    return {
      success: false,
      error: "Invalid descriptor format",
    };
  }

  const [, key] = match;
  const type = cleanDesc.startsWith("sh(wsh")
    ? "sh_wsh"
    : cleanDesc.startsWith("wsh")
    ? "wsh"
    : cleanDesc.startsWith("sh(wpkh")
    ? "sh_wpkh"
    : cleanDesc.startsWith("wpkh")
    ? "wpkh"
    : cleanDesc.startsWith("tr")
    ? "tr"
    : "pkh";

  const keyResult = parseKey(key);
  if (!keyResult.success) {
    logger.error(`Invalid key: ${keyResult.error}`);
    return {
      success: false,
      error: keyResult.error,
    };
  }

  // Convert key to xpub format
  const convertedKey = convertExtendedKey(keyResult.key);
  if (!convertedKey) {
    logger.error("Failed to convert key");
    return {
      success: false,
      error: "Failed to convert key",
    };
  }

  return {
    success: true,
    type,
    key: {
      ...keyResult,
      key: convertedKey,
    },
  };
};

// Parse any descriptor type
export const parseDescriptor = (descriptor) => {
  // Unwrap wsh(...), sh(...), etc. and recursively parse the inner content
  const outerMatch = descriptor.match(/^(wsh|sh|sh\(wpkh)\((.+)\)$/);
  if (outerMatch) {
    return parseDescriptor(outerMatch[2]);
  }

  // First try single-key format since it's more common
  const singleResult = parseSingleKeyDescriptor(descriptor);
  if (singleResult.success) {
    return singleResult;
  }

  // Remove the call to parseMultiSigDescriptor and just return failure for non-single-key
  return {
    success: false,
    error: "Invalid descriptor format",
  };
};

// Derive addresses from a descriptor
export const deriveAddresses = (descriptor, startIndex, count, skip = 0) => {
  const addresses = [];
  let derive;
  for (let i = 0; i < count; i++) {
    const index = startIndex + skip + i;
    try {
      derive ??= compileDescriptor(descriptor);
      addresses.push(derive(index));
    } catch (error) {
      logger.error(`Failed to derive address at index ${index}: ${error.message}`);
      return {
        success: false,
        error: `Failed to derive address at index ${index}: ${error.message}`,
      };
    }
  }
  return {
    success: true,
    data: addresses,
  };
};

// Recursively parse and unwrap descriptor wrappers
function parseDescriptorType(descriptor) {
  let inner = descriptor;
  let wrappers = [];
  while (true) {
    const m = inner.match(/^(\w+)\((.*)\)$/);
    if (!m) break;
    wrappers.push(m[1]);
    inner = m[2];
    if (m[1] === "multi" || m[1] === "sortedmulti") break;
  }
  return { wrappers, inner };
}

// Script type for each chain of wrappers, outermost first, without multi()
const SINGLE_KEY_TYPES = {
  pkh: "p2pkh",
  wpkh: "p2wpkh",
  "sh,wpkh": "p2sh-p2wpkh",
  wsh: "p2wsh",
  "sh,wsh": "p2sh-p2wsh",
  tr: "p2tr",
};
const MULTISIG_TYPES = { sh: "p2sh", wsh: "p2wsh", "sh,wsh": "p2sh-p2wsh" };

// One key of a descriptor, decoded and derived up to its first "*". Returns the
// public key at an index.
const compileKey = (key) => {
  const keyMatch = key.match(/^(\[.*\])?([A-Za-z0-9]+)(\/.*)?$/);
  const xpub = keyMatch ? keyMatch[2] : key;
  const path = keyMatch && keyMatch[3] ? keyMatch[3].replace(/^\//, "") : "";
  const segments = path ? path.split("/") : ["*"];

  const step = (node, seg, index) => {
    if (seg === "*") return node.derive(index);
    if (/^\d+$/.test(seg)) return node.derive(parseInt(seg, 10));
    // An xpub cannot derive hardened children, and parseInt would silently
    // turn "0'" or "0h" into "0", watching the wrong branch.
    throw new Error(
      `Hardened step "${seg}" cannot follow an extended key. Put hardened steps in the key origin, for example [fingerprint/84'/0'/0']xpub/0/*`
    );
  };

  const wildcard = segments.indexOf("*");
  const fixed = wildcard === -1 ? segments.length : wildcard;
  const base = segments
    .slice(0, fixed)
    .reduce(step, bip32.fromBase58(xpub, getKeyNetwork(xpub)));
  const rest = segments.slice(fixed);

  return (index) =>
    rest.reduce((node, seg) => step(node, seg, index), base).publicKey;
};

// Parse a descriptor once and return the function that derives it at an index
export const compileDescriptor = (descriptor) => {
  // Wallet exports end in a checksum, which is dropped without being verified
  const text = descriptor.trim().replace(/#.{8}$/, "");
  if (text.includes("<") && text.includes(";")) {
    throw new Error(
      "Add receive and change as two descriptors: one ending in /0/* and one ending in /1/*."
    );
  }
  const { wrappers, inner } = parseDescriptorType(text);
  const isMulti =
    wrappers.includes("multi") || wrappers.includes("sortedmulti");
  const isSorted = wrappers.includes("sortedmulti");
  let threshold;
  let keys = [inner];
  if (isMulti) {
    const multiMatch = inner.match(/^(\d+),(.+)$/);
    if (!multiMatch) throw new Error("Invalid multi descriptor");
    threshold = parseInt(multiMatch[1], 10);
    keys = multiMatch[2].split(",").map((k) => k.trim());
  }
  const chain = isMulti ? wrappers.slice(0, -1) : wrappers;
  const type = (isMulti ? MULTISIG_TYPES : SINGLE_KEY_TYPES)[chain.join()];

  // Keys are compiled on first use, so that of several faults the same one is
  // reported as when each key was decoded and derived in turn
  const compiled = [];

  return (index) => {
    const pubs = keys.map((key, i) => (compiled[i] ??= compileKey(key))(index));

    if (!type) {
      throw new Error(
        isMulti
          ? "Unsupported multisig wrapper"
          : "Unsupported descriptor type: " + wrappers.join("(")
      );
    }

    const address = scriptAddress({
      type,
      // BIP67 order depends on the derived keys, so it differs between indices
      pubkeys: isSorted ? pubs.sort(Buffer.compare) : pubs,
      threshold,
    });

    if (!address) {
      throw new Error("Failed to generate address");
    }

    return {
      address,
      index,
    };
  };
};

// Derive a single address from a descriptor
export const deriveAddress = (descriptor, index) =>
  compileDescriptor(descriptor)(index);

// What to tell the user about a descriptor that cannot be derived at all, or null
export const descriptorError = (descriptor) => {
  try {
    deriveAddress(descriptor, 0);
    return null;
  } catch (error) {
    return `Invalid descriptor: ${error.message}`;
  }
};
