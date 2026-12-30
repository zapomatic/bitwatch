import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import { deriveAddress } from "../../server/lib/descriptors.js";

const bip32 = BIP32Factory(ecc);
const root = bip32.fromSeed(Buffer.alloc(32, 7));
const accountXpub = root.derivePath("m/84'/0'/0'").neutered().toBase58();
const hardenedMessage = /Hardened step .* cannot follow an extended key/;

test("rejects a hardened marker after the xpub instead of deriving an unhardened branch", () => {
  assert.throws(
    () => deriveAddress(`wpkh(${accountXpub}/0'/*)`, 0),
    hardenedMessage,
  );
  assert.throws(
    () => deriveAddress(`wpkh(${accountXpub}/0/0h/*)`, 0),
    hardenedMessage,
  );
  assert.throws(
    () => deriveAddress(`wpkh(${accountXpub}/84'/0'/0'/0/*)`, 0),
    hardenedMessage,
  );
});

test("still derives from a hardened origin in brackets", () => {
  const withOrigin = `wpkh([00000000/84'/0'/0']${accountXpub}/0/*)`;
  const expected = deriveAddress(`wpkh(${accountXpub}/0/*)`, 3);
  assert.deepEqual(deriveAddress(withOrigin, 3), expected);
});
