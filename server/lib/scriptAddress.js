// Turns public keys into the address of a script type
import {
  decodeSegwitAddress,
  multiScript,
  p2pkh,
  p2sh,
  p2tr,
  p2wpkh,
  p2wsh,
  wpkhScript,
  wshScript,
} from "./bitcoin.js";

// `type` is a script type such as getAddressType returns, plus "p2sh" for bare
// P2SH multisig. Passing `threshold` makes the wrapped script a multisig of
// `pubkeys` (in the order given) instead of the P2WPKH of the first key.
export const scriptAddress = ({ type, pubkeys, threshold }) => {
  const [pubkey] = pubkeys;
  const script =
    threshold === undefined
      ? wpkhScript(pubkey)
      : multiScript(threshold, pubkeys);

  switch (type) {
    case "p2pkh":
      return p2pkh(pubkey);
    case "p2wpkh":
      return p2wpkh(pubkey);
    case "p2sh":
    case "p2sh-p2wpkh":
      return p2sh(script);
    case "p2wsh":
      return p2wsh(script);
    case "p2sh-p2wsh":
      return p2sh(wshScript(script));
    case "p2tr":
      return p2tr(pubkey.subarray(1)); // x-only
    default:
      throw new Error(`Unsupported script type: ${type}`);
  }
};

// Earlier versions encoded the Taproot internal key as the output key.
// Tweaking the key inside such an address gives the correct address, so a stored
// record can be matched to its derivation. Returns null for other addresses.
export const tweakTaprootAddress = (address) => {
  if (!address?.startsWith?.("bc1p")) return null;
  try {
    return p2tr(decodeSegwitAddress(address).program);
  } catch {
    return null;
  }
};
