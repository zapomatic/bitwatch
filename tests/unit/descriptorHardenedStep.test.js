import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { account84 } from "../../test-data/fixed-keys.js";
import { deriveAddress } from "../../server/lib/descriptors.js";

const accountXpub = account84[7];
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
