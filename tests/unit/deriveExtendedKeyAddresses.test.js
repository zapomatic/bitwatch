import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hardenedOrigin } from "../../test-data/fixed-keys.js";
import { deriveExtendedKeyAddresses } from "../../server/lib/deriveExtendedKeyAddresses.js";

// BIP32 test vector 1's seed, recorded from bip32 and bitcoinjs-lib.
// The account key is neutered at m/84'/0'/0'.
const { root, account, receive0, receive1, external0 } = hardenedOrigin;

test("derives native SegWit addresses from an account xpub with a hardened origin", () => {
  const addresses = deriveExtendedKeyAddresses({
    key: account,
    derivationPath: "m/84'/0'/0'",
    count: 2,
  });

  assert.deepEqual(addresses, [
    { address: receive0, index: 0 },
    { address: receive1, index: 1 },
  ]);
});

test("derives the requested external branch after a hardened account origin", () => {
  const addresses = deriveExtendedKeyAddresses({
    key: account,
    derivationPath: "m/84'/0'/0'/0",
    count: 1,
  });

  assert.deepEqual(addresses, [{ address: external0, index: 0 }]);
});

test("rejects hardened derivation that an xpub cannot perform", () => {
  assert.equal(
    deriveExtendedKeyAddresses({
      key: root,
      derivationPath: "m/84'/0'/0'",
      count: 1,
    }),
    null
  );

  assert.equal(
    deriveExtendedKeyAddresses({
      key: account,
      derivationPath: "m/84'/0'/0'/0'",
      count: 1,
    }),
    null
  );
});
