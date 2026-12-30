import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import logger from "./logger.js";
import { getKeyNetwork } from "./extendedKeyUtils.js";
import { scriptAddress } from "./scriptAddress.js";

const bip32 = BIP32Factory(ecc);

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
