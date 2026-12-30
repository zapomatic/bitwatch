import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import { deriveAddresses } from "../../server/lib/descriptors.js";

const key = BIP32Factory(ecc).fromSeed(Buffer.alloc(32, 1)).neutered().toBase58();

test("a trailing checksum does not change derived addresses", () => {
  for (const descriptor of [
    `wpkh(${key}/0/*)`,
    `wsh(sortedmulti(1,${key}/0/*,${key}/1/*))`,
  ]) {
    const expected = deriveAddresses(descriptor, 0, 3);
    assert.equal(expected.success, true);
    assert.deepEqual(deriveAddresses(` ${descriptor}#abcd1234\n`, 0, 3), expected);
  }
});

test("a combined <0;1> descriptor says to add two descriptors", () => {
  const result = deriveAddresses(`wpkh(${key}/<0;1>/*)#abcd1234`, 0, 1);
  assert.equal(result.success, false);
  assert.match(
    result.error,
    /Add receive and change as two descriptors: one ending in \/0\/\* and one ending in \/1\/\*\./
  );
});
