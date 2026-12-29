// The only module that turns public keys into addresses. Every supported key
// prefix is Bitcoin mainnet, which is the bitcoinjs-lib default network.
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";

// Initialize ECC library for Taproot support
bitcoin.initEccLib(ecc);

const { p2ms, p2pkh, p2sh, p2tr, p2wpkh, p2wsh } = bitcoin.payments;

// `internalPubkey` gets the BIP341 tweak; `pubkey` would be used as the already
// tweaked output key.
const taprootAddress = (internalPubkey) => p2tr({ internalPubkey }).address;

// `type` is a script type such as getAddressType returns, plus "p2sh" for bare
// P2SH multisig. Passing `threshold` makes the wrapped script a multisig of
// `pubkeys` (in the order given) instead of the P2WPKH of the first key.
export const scriptAddress = ({ type, pubkeys, threshold }) => {
  const [pubkey] = pubkeys;
  let redeem;
  if (threshold !== undefined) {
    redeem = p2ms({ m: threshold, pubkeys });
  } else if (type !== "p2pkh" && type !== "p2tr") {
    redeem = p2wpkh({ pubkey });
  } else if (pubkey?.length !== 33 || (pubkey[0] !== 2 && pubkey[0] !== 3)) {
    // P2PKH and P2TR would also accept, and silently encode, other key forms
    throw new TypeError("Expected a compressed public key");
  }

  switch (type) {
    case "p2pkh":
      return p2pkh({ pubkey }).address;
    case "p2wpkh":
      return redeem.address;
    case "p2sh":
    case "p2sh-p2wpkh":
      return p2sh({ redeem }).address;
    case "p2wsh":
      return p2wsh({ redeem }).address;
    case "p2sh-p2wsh":
      return p2sh({ redeem: p2wsh({ redeem }) }).address;
    case "p2tr":
      return taprootAddress(pubkey.subarray(1, 33)); // x-only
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
    return taprootAddress(bitcoin.address.fromBech32(address).data) ?? null;
  } catch {
    return null;
  }
};
