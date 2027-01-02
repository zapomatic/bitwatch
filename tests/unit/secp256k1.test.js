import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import recorded from "../../test-data/secp256k1-reference.json" with { type: "json" };
import {
  isPoint,
  isXOnlyPoint,
  pointAddScalar,
  xOnlyPointAddTweak,
} from "../../server/lib/secp256k1.js";

const hex = (text) => Buffer.from(text, "hex");
const scalar = (n) => hex(n.toString(16).padStart(64, "0"));

const FIELD_PRIME = 2n ** 256n - 2n ** 32n - 977n;
const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

// The x coordinates of G, 2G and 3G. The y coordinate of each is even.
const G = "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const G2 = "c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const G3 = "f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9";

// [point, tweak, point + tweak * G, or null when that is not a key]
const additions = [
  ["an ordinary addition", `02${G2}`, 1n, `02${G3}`],
  ["a point added to itself", `02${G}`, 1n, `02${G2}`],
  ["a tweak of 0", `03${G2}`, 0n, `03${G2}`],
  ["an odd point", `03${G}`, 2n, `02${G}`],
  ["a result with an odd y", `03${G3}`, 1n, `03${G2}`],
  ["the largest tweak", `02${G2}`, ORDER - 1n, `02${G}`],
  ["opposite points", `02${G}`, ORDER - 1n, null],
  ["opposite points, odd first", `03${G}`, 1n, null],
  ["a tweak of the group order", `02${G}`, ORDER, null],
  ["a tweak above the group order", `02${G}`, ORDER + 1n, null],
  ["the largest 32-byte tweak", `02${G}`, 2n ** 256n - 1n, null],
];

const X_OFF_CURVE = scalar(5n);
const refusedX = {
  "an x that is not on the curve": X_OFF_CURVE,
  "x = 0": scalar(0n),
  "x = the field prime": scalar(FIELD_PRIME),
  // 1 is on the curve, so this passes if x is reduced instead of refused
  "x = the field prime + 1": scalar(FIELD_PRIME + 1n),
  "the largest 32-byte x": scalar(2n ** 256n - 1n),
};

test("adds a multiple of the generator to a public key", () => {
  for (const [name, point, tweak, sum] of additions) {
    assert.deepEqual(pointAddScalar(hex(point), scalar(tweak)), sum && hex(sum), name);
  }
});

test("adds a multiple of the generator to an x-only key, taking its y as even", () => {
  for (const [name, point, tweak, sum] of additions) {
    if (!point.startsWith("02")) continue;
    const expected = sum && hex(sum.slice(2));
    assert.deepEqual(xOnlyPointAddTweak(hex(point.slice(2)), scalar(tweak)), expected, name);
  }
});

test("accepts a compressed key on the curve only", () => {
  for (const key of [`02${G}`, `03${G}`, `02${scalar(1n).toString("hex")}`]) {
    assert.equal(isPoint(hex(key)), true, key);
  }
  const refused = {
    "no bytes": "",
    "the point at infinity": "00",
    "prefix 00": `00${G}`,
    "prefix 01": `01${G}`,
    "prefix 04": `04${G}`,
    "prefix 05": `05${G}`,
    "an x-only key": G,
    "an extra byte": `02${G}00`,
    "an uncompressed key": `04${G}483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8`,
  };
  for (const [reason, x] of Object.entries(refusedX)) {
    refused[reason] = `02${x.toString("hex")}`;
  }
  for (const [reason, key] of Object.entries(refused)) {
    assert.equal(isPoint(hex(key)), false, reason);
    assert.equal(pointAddScalar(hex(key), scalar(1n)), null, reason);
  }
});

test("accepts an x-only key on the curve only", () => {
  assert.equal(isXOnlyPoint(hex(G)), true);
  const refused = { ...refusedX, "no bytes": hex(""), "a compressed key": hex(`02${G}`) };
  for (const [reason, key] of Object.entries(refused)) {
    assert.equal(isXOnlyPoint(key), false, reason);
    assert.equal(xOnlyPointAddTweak(key, scalar(1n)), null, reason);
  }
});

// Recorded from tiny-secp256k1 2.2.5. See test-data/secp256k1-reference.json.
// A null sum is out of range, which is where that package throws or returns null.
const recordedSum = (text) => (text ? hex(text) : null);

test("matches the recorded curve checks on 1000 keys", () => {
  assert.equal(recorded.random.length, 1000);
  assert.match(recorded.note, /tiny-secp256k1 2\.2\.5/);
  let onCurve = 0;
  for (const item of recorded.random) {
    const publicKey = hex(item.publicKey);
    const tweak = hex(item.tweak);
    const x = publicKey.subarray(1);
    assert.equal(isPoint(publicKey), item.point, item.publicKey);
    assert.equal(isXOnlyPoint(x), item.xOnly, item.publicKey);
    const sum = pointAddScalar(publicKey, tweak);
    assert.deepEqual(sum, recordedSum(item.sum), item.publicKey);
    assert.deepEqual(xOnlyPointAddTweak(x, tweak), recordedSum(item.xOnlySum), item.publicKey);
    if (sum) onCurve++;
  }
  assert.equal(onCurve, recorded.onCurve);
  assert.ok(onCurve > 300 && onCurve < 700, `${onCurve} keys were on the curve`);
});

test("matches recorded cases where a key meets itself or its opposite", () => {
  assert.equal(recorded.selfAndOpposite.length, 100);
  for (const item of recorded.selfAndOpposite) {
    const publicKey = hex(item.publicKey);
    const x = publicKey.subarray(1);
    // The compressed point meets itself. The x-only sum uses the even lift, so
    // it is absent when that point's Y was odd.
    assert.ok(item.sum, item.publicKey);
    assert.deepEqual(pointAddScalar(publicKey, hex(item.tweak)), recordedSum(item.sum), item.publicKey);
    assert.deepEqual(
      xOnlyPointAddTweak(x, hex(item.tweak)),
      recordedSum(item.xOnlySum),
      item.publicKey
    );
    assert.equal(pointAddScalar(publicKey, hex(item.negated)), null, item.publicKey);
    assert.deepEqual(
      xOnlyPointAddTweak(x, hex(item.negated)),
      recordedSum(item.oppositeXOnlySum),
      item.publicKey
    );
  }
});
