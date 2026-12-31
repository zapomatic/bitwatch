import {
  deriveChild,
  MAX_MULTISIG_KEYS,
  parseExtendedPublicKey,
} from "./bitcoin.js";
import logger from "./logger.js";
import { singleKeyError, unsupportedKeyError } from "./extendedKeyUtils.js";
import { scriptAddress } from "./scriptAddress.js";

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
  tr: "p2tr",
};
const MULTISIG_TYPES = { sh: "p2sh", wsh: "p2wsh", "sh,wsh": "p2sh-p2wsh" };

// [origin]xpub/path without its origin
const splitKey = (key) => {
  const [, , xpub = key, path = ""] =
    key.match(/^(\[.*\])?([A-Za-z0-9]+)(\/.*)?$/) ?? [];
  return { xpub, path: path.replace(/^\//, "") };
};

// One key of a descriptor, decoded and derived up to its first "*". Returns the
// public key at an index.
const compileKey = (key) => {
  const { xpub, path } = splitKey(key);
  const segments = path ? path.split("/") : ["*"];

  const step = (node, seg, index) => {
    if (seg === "*") return deriveChild(node, index);
    if (/^\d+$/.test(seg)) return deriveChild(node, parseInt(seg, 10));
    // An xpub cannot derive hardened children, and parseInt would silently
    // turn "0'" or "0h" into "0", watching the wrong branch.
    if (/^(?:\d+|\*)['h]$/i.test(seg)) {
      throw new Error(
        `Hardened step "${seg}" cannot follow an extended key. Put hardened steps in the key origin, for example [fingerprint/84'/0'/0']xpub/0/*`
      );
    }
    throw new Error(
      `Invalid derivation step "${seg}" in descriptor path. Use non-negative numbers and *, for example /0/*`
    );
  };

  const wildcard = segments.indexOf("*");
  const fixed = wildcard === -1 ? segments.length : wildcard;
  const base = segments
    .slice(0, fixed)
    .reduce(step, parseExtendedPublicKey(xpub));
  const rest = segments.slice(fixed);

  return (index) =>
    rest.reduce((node, seg) => step(node, seg, index), base).publicKey;
};

const parseDescriptor = (descriptor) => {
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
  const chain = (isMulti ? wrappers.slice(0, -1) : wrappers).join();
  return { wrappers, chain, isMulti, isSorted, threshold, keys };
};

// Why the keys cannot be used, or would give addresses that no wallet uses, or null
const keysError = ({ chain, isMulti, keys }) => {
  const xpubs = keys.map((key) => splitKey(key).xpub);
  if (isMulti) {
    if (keys.length > MAX_MULTISIG_KEYS) {
      return `Bitwatch supports at most ${MAX_MULTISIG_KEYS} keys in a multisig descriptor.`;
    }
    return xpubs.map(unsupportedKeyError).find(Boolean) ?? null;
  }
  return (
    singleKeyError(xpubs[0]) ??
    (chain === "wsh" || chain === "sh,wsh"
      ? "wsh() needs a multisig script such as sortedmulti(...), not a single key."
      : null)
  );
};

// The same for a saved descriptor. Other faults are not reported here.
export const descriptorKeysError = (descriptor) => {
  try {
    return keysError(parseDescriptor(descriptor));
  } catch {
    return null;
  }
};

// Parse a descriptor once and return the function that derives it at an index
export const compileDescriptor = (descriptor) => {
  const parsed = parseDescriptor(descriptor);
  const unsupported = keysError(parsed);
  if (unsupported) throw new Error(unsupported);
  const { wrappers, chain, isMulti, isSorted, threshold, keys } = parsed;
  const type = (isMulti ? MULTISIG_TYPES : SINGLE_KEY_TYPES)[chain];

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

    return {
      address,
      index,
    };
  };
};

// Derive a single address from a descriptor
export const deriveAddress = (descriptor, index) =>
  compileDescriptor(descriptor)(index);

// An explicit path without "*" gives the same key at every index
const isFixedKey = (key) => {
  const { path } = splitKey(key);
  return path !== "" && !path.split("/").includes("*");
};

// Why a descriptor that the user enters cannot be used, or null. Saved ones may
// still have a fixed path, so deriveAddresses and compileDescriptor accept it.
export const descriptorError = (descriptor) => {
  try {
    deriveAddress(descriptor, 0);
    // Checked last, so that any other fault is reported ahead of it
    if (parseDescriptor(descriptor).keys.some(isFixedKey)) {
      throw new Error(
        "Descriptor key path must include a wildcard (*), such as /0/*. To watch a single fixed address, use Add Address."
      );
    }
    return null;
  } catch (error) {
    return `Invalid descriptor: ${error.message}`;
  }
};
