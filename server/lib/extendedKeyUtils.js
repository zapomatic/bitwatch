export const PRIVATE_KEY_ERROR =
  "This is a private key. Bitwatch only needs the public key (xpub). Never paste a private key into a watching tool.";

// An extended private key (xprv, yprv, zprv, tprv...) anywhere in the text, such
// as inside a descriptor or after an origin like [fingerprint/84h]. The \b stops
// a match in the middle of a public key's base58 text.
const PRIVATE_KEY_PATTERN = /\b[a-z]prv[1-9A-HJ-NP-Za-km-z]{20,}/i;

export const hasPrivateKey = (text) =>
  typeof text === "string" && PRIVATE_KEY_PATTERN.test(text);

const COSIGNER_KEY_ERROR =
  "This is one cosigner's key from a multisig wallet, so it cannot give the wallet's addresses. Add the wallet's full descriptor instead, such as wsh(sortedmulti(...)).";
const TESTNET_KEY_ERROR = "Testnet keys are not supported.";

// Why a key cannot be used anywhere, or null. The testnet prefixes are tpub, upub,
// vpub and their multisig forms Upub and Vpub (SLIP-132).
export const unsupportedKeyError = (key) => {
  if (hasPrivateKey(key)) return PRIVATE_KEY_ERROR;
  return /^[tuv]pub/i.test(key) ? TESTNET_KEY_ERROR : null;
};

// Why a key cannot be watched on its own, or null. Ypub and Zpub are registered
// for multisig cosigners, so they are only valid inside multi() or sortedmulti().
export const singleKeyError = (key) =>
  /^[YZ]pub/.test(key) ? COSIGNER_KEY_ERROR : unsupportedKeyError(key);

// Get address type for a key
export const getAddressType = (key, derivationPath = "") => {
  const lk = key.toLowerCase();
  if (lk.startsWith("zpub")) return "p2wpkh";
  if (lk.startsWith("ypub")) return "p2sh-p2wpkh";

  // xpub does not carry script-type metadata. When the user supplies a BIP
  // purpose path, use that path to preserve the address type it describes.
  const purposeMatch = derivationPath
    .trim()
    .match(/^m\/(44|49|84|86)(?:['h])?(?:\/|$)/i);
  if (purposeMatch) {
    const addressTypes = {
      44: "p2pkh",
      49: "p2sh-p2wpkh",
      84: "p2wpkh",
      86: "p2tr",
    };
    return addressTypes[purposeMatch[1]];
  }

  return "p2pkh";
};
