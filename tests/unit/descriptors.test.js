import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BIP32Factory } from "bip32";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";
import {
  deriveAddress,
  deriveAddresses,
  descriptorError,
} from "../../server/lib/descriptors.js";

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

// Recorded from the implementation that decoded and derived every key from
// scratch for each index, so they do not depend on the code under test
const [A, B, C] = accounts.map((node) => node.toBase58());
const recorded = [
  [
    `pkh(${A}/0/*/7/2)`,
    [
      "1CAV31NBy2DHRQxPWeyJ73CbMKF1xpBBci",
      "1A2VsQe3u242irojeS2TSm8cer44KbwEPz",
      "1Pjx5BvMiqHA9Kn9kcChJXzjm6eCvptfEE",
    ],
  ],
  [
    `wpkh(${A}/0/*/7/2)`,
    [
      "bc1q0f6g0pf0sc045rjyxw2grwqmta4q06ehkzwzt5",
      "bc1qvvq6trat4rnmjv744urquxc97eva64mqvc8d2n",
      "bc1ql9ert29nzc0c6m3ezmvlwpagactd2599uut5ry",
    ],
  ],
  [
    `sh(wpkh(${A}/0/*/7/2))`,
    [
      "3HfcABh8AJ3ckkjhPC947ji2SjfnFWV2ja",
      "35xfFE7DzG1DMKF1ZEiJyipcPoZMzLQpxg",
      "395cKxWUeZNsJZ4sWwzzmcyt9JZnnnWdyB",
    ],
  ],
  [
    `tr(${A}/0/*/7/2)`,
    [
      "bc1prg663f5dachqeuat8c4ny85ns7kg2l54ughrrh3facuczklf7pnsl3ew4y",
      "bc1pju4l5wu270pthlwdng34zwsenr2wwxw48wh5cgju6rhfc44yufjs6j2hwx",
      "bc1p6yxnj2mx0g8kz6mv02fzdrufsapt9pfv0es5v3hv8uvny3dvdqrq6j80g8",
    ],
  ],
  [
    `wpkh(${A}/*/0)`,
    [
      "bc1qs4e0kfn79e27gh84hyxv42u06ewyy7u6ur4y7f",
      "bc1qy5wkt7wcwejddhnh0xukqu5mc5ahk0tvq466z2",
      "bc1qzypzma7f2g89rkf8363cvw56l7jtx43ahv35y6",
    ],
  ],
  [
    `wpkh(${A}/*/*)`,
    [
      "bc1qzl5n7jajt42zzfxqdl9uy4er45um2k6279v48t",
      "bc1qegmj5ktxdp53fcdvpn3t3esh59prk4h3tkxmc5",
      "bc1qeruh7ef2tvsfvwekcdt22cwvrx74xka2u3r429",
    ],
  ],
  [
    `tr(${A}/0)`,
    [
      "bc1psp453fc3gt4z892nzuytq2ffvn43dgmc09e2h65h8mtqyjrvn7lscj9x4n",
      "bc1psp453fc3gt4z892nzuytq2ffvn43dgmc09e2h65h8mtqyjrvn7lscj9x4n",
      "bc1psp453fc3gt4z892nzuytq2ffvn43dgmc09e2h65h8mtqyjrvn7lscj9x4n",
    ],
  ],
  [
    `sh(multi(2,${A}/0/*,${B}/0/*,${C}/0/*))`,
    [
      "3KpAUUrszjdEGZvAqvCWxhZtem4rLf2Ltv",
      "34RcdN9HBXZMNJTiejXGPyb9tNXPwMyy8T",
      "3HUKjcrNG3fZuDVu46Dww7Pgr9gPzahi14",
    ],
  ],
  [
    `sh(sortedmulti(2,${A}/0/*,${B}/0/*,${C}/0/*))`,
    [
      "3CREbBdkb99bqroE32D86KBUXrFtX7422M",
      "35K3iv8QjFjM6c1QbG5MByztREgKftU27B",
      "32LVVyzx1o35SVVUcuD1Up38ePpmMcSrjc",
    ],
  ],
  [
    `wsh(multi(2,${A}/0/*,${B}/0/*,${C}/0/*))`,
    [
      "bc1qew5nm20ve3s55u84dpvse45awfpmfyt0xrz347wdh6tpngytvsrq0e7p5y",
      "bc1qullf3en3mdd00c2ms478d8tldhpu5ftnpazqnvj22uh9088tphfsvs838l",
      "bc1q3ldnqudgjtgnl8pl0cmwpyeq24sp0y00cme3wwpe85jwzph74shqsykgg4",
    ],
  ],
  [
    `wsh(sortedmulti(2,${A}/0/*,${B}/0/*,${C}/0/*))`,
    [
      "bc1qlc4fx96x6hyx3xw2de0vmddwmeklhhxq3t2l9zrc073tlh4hhgsqhtlmv8",
      "bc1qsfek4rm3dw6e3g8dqu5086rvpnuuyq2nfauy35ztzx44mn8535xsyy2d7e",
      "bc1quxl47an2kyzxh9j3rjt2pcj0t6acuwcn4ha5w40raj3htekwye5qf2r7mv",
    ],
  ],
  [
    `sh(wsh(multi(2,${A}/0/*,${B}/0/*,${C}/0/*)))`,
    [
      "3EkNQfSvGPTFbtLgzQTKhWc8XFv6ZFJkbi",
      "3QEYwcgRqz9DCrAgBhNiS81UVdNk1C9W5P",
      "39tFG2kXTYeFuphi1KsjD2YXbU9pMxinPf",
    ],
  ],
  [
    `sh(wsh(sortedmulti(2,${A}/0/*,${B}/0/*,${C}/0/*)))`,
    [
      "3CvCHLb5Gw2tL3fhXykrX7V9ptv6to9BmG",
      "3J8ZTAD9yjSYyVCYNv4XAnKiuNNPi4EnFE",
      "38y4rCboqCLDeNmNqNFc9ZP6cKZHt71sYD",
    ],
  ],
];

test("derives a batch with the recorded addresses and indices", () => {
  for (const [descriptor, addresses] of recorded) {
    const expected = addresses.map((address, i) => ({ address, index: 4 + i }));
    assert.deepEqual(
      deriveAddresses(descriptor, 1, 3, 3),
      { success: true, data: expected },
      descriptor
    );
    // out of order, so nothing can carry over from one index to the next
    for (const { address, index } of [...expected].reverse()) {
      assert.equal(deriveAddress(descriptor, index).address, address);
    }
  }
});

test("a batch reports the first index it could not derive", () => {
  assert.deepEqual(deriveAddresses(`wpkh(${A}/0/*)`, 0x7fffffff, 2), {
    success: false,
    error:
      "Failed to derive address at index 2147483648: An address index must be a whole number from 0 to 2147483647",
  });
  assert.deepEqual(deriveAddresses("wpkh(nonsense)", 2, 1, 3), {
    success: false,
    error: "Failed to derive address at index 5: Invalid checksum",
  });
});

test("of several faults, the one in the earliest key is reported", () => {
  assert.match(
    descriptorError(`wsh(multi(2,${A}/*/0',nonsense))`),
    /^Invalid descriptor: Hardened step "0'"/
  );
  assert.equal(descriptorError(`wpkh(${A}/0/*)`), null);
});

const NO_WILDCARD =
  "Descriptor key path must include a wildcard (*), such as /0/*. To watch a single fixed address, use Add Address.";

test("a key path without a wildcard is reported", () => {
  for (const descriptor of [
    `wpkh(${A}/0)`,
    `pkh(${A}/0/0)`,
    `sh(wpkh([00000000/49'/0'/0']${A}/0))`,
    `tr(${A}/0)#abcd1234`,
    `wsh(sortedmulti(2,${A}/0/*,${B}/0))`,
    `sh(multi(2,${A}/0,${B}/0/*))`,
  ]) {
    assert.equal(
      descriptorError(descriptor),
      `Invalid descriptor: ${NO_WILDCARD}`,
      descriptor
    );
  }
});

test("accepts bare keys and wildcard paths", () => {
  for (const path of ["", "/0/*", "/*/0", "/*/*"]) {
    const descriptor = `wpkh([00000000/84'/0'/0']${A}${path})`;
    assert.equal(descriptorError(descriptor), null, path);
  }
});

// The gap limit of a saved one still has to grow: one cosigner with a wildcard
// is enough to give a new address at each index
test("a saved multisig with one fixed key still derives new addresses", () => {
  const { success, data } = deriveAddresses(
    `wsh(sortedmulti(2,${A}/0/*,${B}/0))`,
    5,
    3
  );
  assert.equal(success, true);
  assert.equal(new Set(data.map(({ address }) => address)).size, 3);
});
