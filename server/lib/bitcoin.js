// The Bitcoin encodings that Bitwatch needs: extended public keys and mainnet
// addresses. Nothing here signs or accepts a private key. The elliptic curve
// arithmetic stays in tiny-secp256k1.
import { createHash, createHmac } from "node:crypto";
import * as ecc from "tiny-secp256k1";

const digest = (algorithm, parts) =>
  parts.reduce((hash, part) => hash.update(part), createHash(algorithm)).digest();
const sha256 = (...parts) => digest("sha256", parts);
const hash160 = (data) => digest("ripemd160", [sha256(data)]);

// --- Base58Check -----------------------------------------------------------

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const checksum = (payload) => sha256(sha256(payload)).subarray(0, 4);

export const base58checkEncode = (payload) => {
  const data = Buffer.concat([payload, checksum(payload)]);
  let text = "";
  for (let n = BigInt(`0x${data.toString("hex")}`); n > 0n; n /= 58n) {
    text = BASE58[Number(n % 58n)] + text;
  }
  // The number drops leading zero bytes, so each one is written as a "1"
  return "1".repeat(data.findIndex((byte) => byte !== 0)) + text;
};

export const base58checkDecode = (text) => {
  let n = 0n;
  for (const character of text) {
    const value = BASE58.indexOf(character);
    if (value === -1) throw new Error("Non-base58 character");
    n = n * 58n + BigInt(value);
  }
  const hex = n ? n.toString(16) : "";
  const data = Buffer.concat([
    Buffer.alloc(text.match(/^1*/)[0].length),
    Buffer.from(hex.padStart(hex.length + (hex.length % 2), "0"), "hex"),
  ]);
  const payload = data.subarray(0, -4);
  if (!checksum(payload).equals(data.subarray(-4))) {
    throw new Error("Invalid checksum");
  }
  return payload;
};

// --- Segwit addresses (BIP173 and BIP350) ----------------------------------

const BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
// The mainnet prefix "bc", expanded for the checksum as BIP173 describes
const PREFIX_WORDS = [3, 3, 0, 2, 3];
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

const polymod = (words) =>
  words.reduce((state, word) => {
    const top = state >>> 25;
    return GENERATOR.reduce(
      (next, value, bit) => ((top >> bit) & 1 ? next ^ value : next),
      ((state & 0x1ffffff) << 5) ^ word
    );
  }, 1);

// Version 0 uses Bech32 and later versions use Bech32m
const checksumConstant = (version) => (version === 0 ? 1 : 0x2bc830a3);

// Splits numbers of `from` bits into groups of `to` bits. The bits that do not
// fill a last group are returned apart: encoding pads them, decoding checks them.
const regroup = (values, from, to) => {
  const groups = [];
  let rest = 0;
  let bits = 0;
  for (const value of values) {
    rest = (rest << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      groups.push(rest >> bits);
      rest &= (1 << bits) - 1;
    }
  }
  return { groups, rest, bits };
};

export const encodeSegwitAddress = (version, program) => {
  const { groups, rest, bits } = regroup(program, 8, 5);
  const words = [version, ...groups];
  if (bits) words.push(rest << (5 - bits));
  const check =
    polymod([...PREFIX_WORDS, ...words, 0, 0, 0, 0, 0, 0]) ^
    checksumConstant(version);
  for (let shift = 25; shift >= 0; shift -= 5) words.push((check >> shift) & 31);
  return `bc1${words.map((word) => BECH32[word]).join("")}`;
};

// Uppercase Bech32 (common in QR codes) names the same address as lowercase,
// which is the form Mempool uses. Base58 addresses are case-sensitive.
export const canonicalAddress = (address) =>
  /^BC1/.test(address) ? address.toLowerCase() : address;

// The witness version and program of a mainnet segwit address, or null
export const decodeSegwitAddress = (address) => {
  // Mixed case is not allowed
  if (!/^(bc1[a-z0-9]{7,87}|BC1[A-Z0-9]{7,87})$/.test(address)) return null;
  const words = [...address.toLowerCase().slice(3)].map((character) =>
    BECH32.indexOf(character)
  );
  const [version] = words;
  if (
    words.includes(-1) ||
    version > 16 ||
    polymod([...PREFIX_WORDS, ...words]) !== checksumConstant(version)
  ) {
    return null;
  }

  const { groups, rest, bits } = regroup(words.slice(1, -6), 5, 8);
  if (bits >= 5 || rest !== 0) return null;
  const { length } = groups;
  if (length < 2 || length > 40) return null;
  if (version === 0 && length !== 20 && length !== 32) return null;
  return { version, program: Buffer.from(groups) };
};

// --- Scripts and addresses -------------------------------------------------

const PUBKEY_HASH = Buffer.from([0x00]);
const SCRIPT_HASH = Buffer.from([0x05]);
const MAX_P2SH_SCRIPT = 520;
// Bitcoin allows 20 keys in wsh(), but numbers above 16 have no opcode of their
// own and need another encoding, which is not supported here
export const MAX_MULTISIG_KEYS = 16;

export const wpkhScript = (pubkey) =>
  Buffer.concat([Buffer.from([0x00, 20]), hash160(pubkey)]);

export const wshScript = (script) =>
  Buffer.concat([Buffer.from([0x00, 32]), sha256(script)]);

export const multiScript = (threshold, pubkeys) => {
  const count = pubkeys.length;
  if (count > MAX_MULTISIG_KEYS || !(threshold >= 1 && threshold <= count)) {
    throw new Error(
      `A multisig needs 1 to ${MAX_MULTISIG_KEYS} keys and a threshold from 1 to the number of keys`
    );
  }
  return Buffer.concat([
    Buffer.from([0x50 + threshold]),
    ...pubkeys.flatMap((pubkey) => [Buffer.from([pubkey.length]), pubkey]),
    Buffer.from([0x50 + count, 0xae]), // OP_CHECKMULTISIG
  ]);
};

export const p2pkh = (pubkey) =>
  base58checkEncode(Buffer.concat([PUBKEY_HASH, hash160(pubkey)]));

export const p2sh = (script) => {
  if (script.length > MAX_P2SH_SCRIPT) {
    throw new Error(`P2SH script is larger than ${MAX_P2SH_SCRIPT} bytes`);
  }
  return base58checkEncode(Buffer.concat([SCRIPT_HASH, hash160(script)]));
};

export const p2wpkh = (pubkey) => encodeSegwitAddress(0, hash160(pubkey));

export const p2wsh = (script) => encodeSegwitAddress(0, sha256(script));

// Takes the 32-byte internal key and applies the BIP341 tweak for a key without
// a script tree, so an already tweaked output key must not be passed here
export const p2tr = (internalKey) => {
  const tag = sha256("TapTweak");
  const output = ecc.xOnlyPointAddTweak(internalKey, sha256(tag, tag, internalKey));
  if (!output) throw new Error("Cannot tweak the Taproot key");
  return encodeSegwitAddress(1, output.xOnlyPubkey);
};

// Whether the text is a mainnet address that can receive bitcoin
export const isAddress = (text) => {
  const segwit = decodeSegwitAddress(text);
  if (segwit) {
    const { version, program } = segwit;
    return version !== 1 || (program.length === 32 && ecc.isXOnlyPoint(program));
  }
  try {
    const payload = base58checkDecode(text);
    const version = payload.subarray(0, 1);
    return (
      payload.length === 21 &&
      (version.equals(PUBKEY_HASH) || version.equals(SCRIPT_HASH))
    );
  } catch {
    return false;
  }
};

// --- Extended public keys (BIP32) ------------------------------------------

// The mainnet version bytes that SLIP-132 registers for public keys
const PUBLIC_VERSIONS = new Set([
  0x0488b21e, // xpub
  0x049d7cb2, // ypub
  0x0295b43f, // Ypub
  0x04b24746, // zpub
  0x02aa7ed3, // Zpub
]);
// Higher indexes are hardened, which needs the private key
export const MAX_CHILD_INDEX = 0x7fffffff;

export const parseExtendedPublicKey = (text) => {
  const data = base58checkDecode(text);
  if (data.length !== 78 || !PUBLIC_VERSIONS.has(data.readUInt32BE(0))) {
    throw new Error("Not an extended public key such as an xpub");
  }
  const depth = data[4];
  // A master key has no parent and no child number
  if (depth === 0 && data.subarray(5, 13).some((byte) => byte !== 0)) {
    throw new Error("Invalid extended public key");
  }
  const publicKey = data.subarray(45);
  if (!ecc.isPoint(publicKey)) throw new Error("Invalid extended public key");
  return { depth, chainCode: data.subarray(13, 45), publicKey };
};

export const deriveChild = ({ depth, chainCode, publicKey }, index) => {
  if (!Number.isInteger(index) || index < 0 || index > MAX_CHILD_INDEX) {
    throw new Error(
      `An address index must be a whole number from 0 to ${MAX_CHILD_INDEX}`
    );
  }
  const childNumber = Buffer.alloc(4);
  childNumber.writeUInt32BE(index);
  const hmac = createHmac("sha512", chainCode)
    .update(publicKey)
    .update(childNumber)
    .digest();
  const child = ecc.pointAddScalar(publicKey, hmac.subarray(0, 32), true);
  if (!child) throw new Error(`There is no key at index ${index}`);
  return {
    depth: depth + 1,
    chainCode: hmac.subarray(32),
    publicKey: Buffer.from(child),
  };
};
