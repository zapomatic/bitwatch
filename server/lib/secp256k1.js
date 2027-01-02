// Arithmetic on secp256k1 points for public keys. Node's own OpenSSL checks and
// decodes the keys and multiplies the generator, so that only the addition of two
// points is done here. How long BigInt arithmetic takes depends on the values, so
// never pass a private key to this module.
import { createECDH, ECDH } from "node:crypto";

const CURVE = "secp256k1";
const FIELD_PRIME = 2n ** 256n - 2n ** 32n - 977n;
const EVEN = Buffer.from([0x02]);
const ODD = Buffer.from([0x03]);

const mod = (n) => ((n % FIELD_PRIME) + FIELD_PRIME) % FIELD_PRIME;

// The extended Euclidean algorithm. n must not be a multiple of the field prime.
const invert = (n) => {
  let [a, b] = [mod(n), FIELD_PRIME];
  let [x, y] = [1n, 0n];
  while (a > 1n) {
    const quotient = b / a;
    [a, b] = [b - quotient * a, a];
    [x, y] = [y - quotient * x, x];
  }
  return x;
};

// Returns null for the point at infinity, which has no coordinates
const add = ([x1, y1], [x2, y2]) => {
  if (x1 === x2 && y1 !== y2) return null;
  const slope =
    x1 === x2
      ? mod(3n * x1 * x1 * invert(2n * y1))
      : mod((y2 - y1) * invert(x2 - x1));
  const x = mod(slope * slope - x1 - x2);
  return [x, mod(slope * (x1 - x) - y1)];
};

// From an uncompressed key: a prefix byte, then x and y
const coordinates = (key) =>
  [1, 33].map((start) => BigInt(`0x${key.toString("hex", start, start + 32)}`));

// The point of a compressed public key, or null if it is not one
const decode = (publicKey) => {
  // OpenSSL also takes uncompressed keys and the point at infinity
  if (publicKey.length !== 33) return null;
  try {
    return coordinates(
      ECDH.convertKey(publicKey, CURVE, undefined, undefined, "uncompressed")
    );
  } catch {
    return null;
  }
};

const generator = createECDH(CURVE);

// Node names the factor a private key. Here it is a hash of public data.
const multiplyGenerator = (factor) => {
  try {
    generator.setPrivateKey(factor);
  } catch {
    return null; // the group order or higher
  }
  return coordinates(generator.getPublicKey());
};

const toBytes = (x) => Buffer.from(x.toString(16).padStart(64, "0"), "hex");

// An x-only key stands for the point with an even y
const withEvenY = (x) => Buffer.concat([EVEN, x]);

export const isPoint = (publicKey) => decode(publicKey) !== null;

export const isXOnlyPoint = (x) => isPoint(withEvenY(x));

// Adds tweak * G to a compressed public key. Returns null if the key or the tweak
// is not valid, or if the sum is the point at infinity.
export const pointAddScalar = (publicKey, tweak) => {
  const point = decode(publicKey);
  if (!point) return null;
  // OpenSSL refuses a factor of 0, which leaves the point as it is
  if (tweak.every((byte) => byte === 0)) return publicKey;
  const multiple = multiplyGenerator(tweak);
  const sum = multiple && add(point, multiple);
  return sum && Buffer.concat([sum[1] & 1n ? ODD : EVEN, toBytes(sum[0])]);
};

// The same for a 32-byte x-only key
export const xOnlyPointAddTweak = (x, tweak) =>
  pointAddScalar(withEvenY(x), tweak)?.subarray(1) ?? null;
