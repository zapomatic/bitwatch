import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";
import { deriveAddress } from "../../server/lib/descriptors.js";

const bip32 = BIP32Factory(ecc);
const accounts = [1, 2, 3].map((byte) =>
  bip32.fromSeed(Buffer.alloc(32, byte)).neutered()
);
const keys = accounts.map((node) => `${node.toBase58()}/0/*`).join(",");

const multisig = (index, sorted) => {
  const pubkeys = accounts.map((node) => node.derive(0).derive(index).publicKey);
  if (sorted) pubkeys.sort(Buffer.compare);
  return bitcoin.payments.p2ms({ m: 2, pubkeys });
};
const p2sh = (redeem) => bitcoin.payments.p2sh({ redeem }).address;
const p2wsh = (redeem) => bitcoin.payments.p2wsh({ redeem });

const wrappers = {
  "sh(wsh(": (ms) => p2sh(p2wsh(ms)),
  "wsh(": (ms) => p2wsh(ms).address,
  "sh(": (ms) => p2sh(ms),
};

for (const [wrapper, expected] of Object.entries(wrappers)) {
  for (const multi of ["multi", "sortedmulti"]) {
    const close = ")".repeat(wrapper.split("(").length);
    test(`derives ${wrapper}${multi}(...${close} addresses`, () => {
      const descriptor = `${wrapper}${multi}(2,${keys}${close}`;
      for (let index = 0; index < 5; index++) {
        assert.equal(
          deriveAddress(descriptor, index).address,
          expected(multisig(index, multi === "sortedmulti"))
        );
      }
    });
  }
}
