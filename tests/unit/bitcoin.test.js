import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import reference from "../../test-data/bitcoin-reference.json" with { type: "json" };
import {
  base58checkDecode,
  base58checkEncode,
  decodeSegwitAddress,
  deriveChild,
  encodeSegwitAddress,
  isAddress,
  multiScript,
  p2sh,
  p2tr,
  parseExtendedPublicKey,
  wpkhScript,
} from "../../server/lib/bitcoin.js";
import { scriptAddress } from "../../server/lib/scriptAddress.js";

// A wrong address shows a zero balance and never alerts, so nobody would notice.
// Every literal below is copied from a BIP: never regenerate one from this code.
// scriptAddress.test.js has the BIP44, BIP49, BIP84 and BIP86 account vectors.
const hex = (text) => Buffer.from(text, "hex");

// [parent, index, child] for each public derivation in BIP32 test vectors 1 and 2
const derivations = [
  [
    "xpub68Gmy5EdvgibQVfPdqkBBCHxA5htiqg55crXYuXoQRKfDBFA1WEjWgP6LHhwBZeNK1VTsfTFUHCdrfp1bgwQ9xv5ski8PX9rL2dZXvgGDnw",
    1,
    "xpub6ASuArnXKPbfEwhqN6e3mwBcDTgzisQN1wXN9BJcM47sSikHjJf3UFHKkNAWbWMiGj7Wf5uMash7SyYq527Hqck2AxYysAA7xmALppuCkwQ",
  ],
  [
    "xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5",
    2,
    "xpub6FHa3pjLCk84BayeJxFW2SP4XRrFd1JYnxeLeU8EqN3vDfZmbqBqaGJAyiLjTAwm6ZLRQUMv1ZACTj37sR62cfN7fe5JnJ7dh8zL4fiyLHV",
  ],
  [
    "xpub6FHa3pjLCk84BayeJxFW2SP4XRrFd1JYnxeLeU8EqN3vDfZmbqBqaGJAyiLjTAwm6ZLRQUMv1ZACTj37sR62cfN7fe5JnJ7dh8zL4fiyLHV",
    1000000000,
    "xpub6H1LXWLaKsWFhvm6RVpEL9P4KfRZSW7abD2ttkWP3SSQvnyA8FSVqNTEcYFgJS2UaFcxupHiYkro49S8yGasTvXEYBVPamhGW6cFJodrTHy",
  ],
  [
    "xpub661MyMwAqRbcFW31YEwpkMuc5THy2PSt5bDMsktWQcFF8syAmRUapSCGu8ED9W6oDMSgv6Zz8idoc4a6mr8BDzTJY47LJhkJ8UB7WEGuduB",
    0,
    "xpub69H7F5d8KSRgmmdJg2KhpAK8SR3DjMwAdkxj3ZuxV27CprR9LgpeyGmXUbC6wb7ERfvrnKZjXoUmmDznezpbZb7ap6r1D3tgFxHmwMkQTPH",
  ],
  [
    "xpub6ASAVgeehLbnwdqV6UKMHVzgqAG8Gr6riv3Fxxpj8ksbH9ebxaEyBLZ85ySDhKiLDBrQSARLq1uNRts8RuJiHjaDMBU4Zn9h8LZNnBC5y4a",
    1,
    "xpub6DF8uhdarytz3FWdA8TvFSvvAh8dP3283MY7p2V4SeE2wyWmG5mg5EwVvmdMVCQcoNJxGoWaU9DCWh89LojfZ537wTfunKau47EL2dhHKon",
  ],
  [
    "xpub6ERApfZwUNrhLCkDtcHTcxd75RbzS1ed54G1LkBUHQVHQKqhMkhgbmJbZRkrgZw4koxb5JaHWkY4ALHY2grBGRjaDMzQLcgJvLJuZZvRcEL",
    2,
    "xpub6FnCn6nSzZAw5Tw7cgR9bi15UV96gLZhjDstkXXxvCLsUXBGXPdSnLFbdpq8p9HmGsApME5hQTZ3emM2rnY5agb9rXpVGyy3bdW6EEgAtqt",
  ],
];

// BIP32 test vector 5, and one valid private key
const refusedKeys = {
  "pubkey version / prvkey mismatch":
    "xpub661MyMwAqRbcEYS8w7XLSVeEsBXy79zSzH1J8vCdxAZningWLdN3zgtU6LBpB85b3D2yc8sfvZU521AAwdZafEz7mnzBBsz4wKY5fTtTQBm",
  "prvkey version / pubkey mismatch":
    "xprv9s21ZrQH143K24Mfq5zL5MhWK9hUhhGbd45hLXo2Pq2oqzMMo63oStZzFGTQQD3dC4H2D5GBj7vWvSQaaBv5cxi9gafk7NF3pnBju6dwKvH",
  "invalid pubkey prefix 04":
    "xpub661MyMwAqRbcEYS8w7XLSVeEsBXy79zSzH1J8vCdxAZningWLdN3zgtU6Txnt3siSujt9RCVYsx4qHZGc62TG4McvMGcAUjeuwZdduYEvFn",
  "invalid pubkey prefix 01":
    "xpub661MyMwAqRbcEYS8w7XLSVeEsBXy79zSzH1J8vCdxAZningWLdN3zgtU6N8ZMMXctdiCjxTNq964yKkwrkBJJwpzZS4HS2fxvyYUA4q2Xe4",
  "zero depth with non-zero parent fingerprint":
    "xpub661no6RGEX3uJkY4bNnPcw4URcQTrSibUZ4NqJEw5eBkv7ovTwgiT91XX27VbEXGENhYRCf7hyEbWrR3FewATdCEebj6znwMfQkhRYHRLpJ",
  "zero depth with non-zero index":
    "xpub661MyMwAuDcm6CRQ5N4qiHKrJ39Xe1R1NyfouMKTTWcguwVcfrZJaNvhpebzGerh7gucBvzEQWRugZDuDXjNDRmXzSZe4c7mnTK97pTvGS8",
  "unknown extended key version":
    "DMwo58pR1QLEFihHiXPVykYB6fJmsTeHvyTp7hRThAtCX8CvYzgPcn8XnmdfHGMQzT7ayAmfo4z3gY5KfbrZWZ6St24UVf2Qgo6oujFktLHdHY4",
  "pubkey that is not on the curve":
    "xpub661MyMwAqRbcEYS8w7XLSVeEsBXy79zSzH1J8vCdxAZningWLdN3zgtU6Q5JXayek4PRsn35jii4veMimro1xefsM58PgBMrvdYre8QyULY",
  "invalid checksum":
    "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHL",
  "valid private key":
    "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi",
};

test("derives the BIP32 public child keys", () => {
  for (const [parent, index, child] of derivations) {
    assert.deepEqual(
      deriveChild(parseExtendedPublicKey(parent), index),
      parseExtendedPublicKey(child)
    );
  }
});

test("refuses the invalid BIP32 keys and private keys", () => {
  for (const [reason, key] of Object.entries(refusedKeys)) {
    assert.throws(() => parseExtendedPublicKey(key), Error, reason);
  }
});

test("refuses a child index that a public key cannot derive", () => {
  const node = parseExtendedPublicKey(derivations[0][0]);
  for (const index of [-1, 1.5, 2 ** 31, 2 ** 32, NaN, "0", undefined]) {
    assert.throws(() => deriveChild(node, index), /whole number/, String(index));
  }
});

test("wraps a key as BIP49 describes", () => {
  const script = wpkhScript(
    hex("03a1af804ac108a8a51782198c2d034b28bf90c8803f5a53f76276fa69a4eae77f")
  );
  assert.deepEqual(script, hex("001438971f73930f6c141d977ac4fd4a727c854935b3"));
  // The address in BIP49 is for testnet, so compare the hash inside it
  assert.deepEqual(
    base58checkDecode(p2sh(script)),
    hex("05336caa13e08b96080a32b5d818d59b4ab3b36742")
  );
});

test("tweaks a Taproot key without scripts as BIP341 describes", () => {
  assert.equal(
    p2tr(hex("d6889cb081036e0faefa3a35157ad71086b123b2b144b649798b494c300a961d")),
    "bc1p2wsldez5mud2yam29q22wgfh9439spgduvct83k3pm50fcxa5dps59h4z5"
  );
});

// The valid mainnet addresses in BIP173 and BIP350: [address, version, program,
// whether it can be watched]. A 40-byte version 1 program is not a Taproot key.
const PROGRAM = "751e76e8199196d454941c45d1b3a323f1433bd6";
const segwitVectors = [
  ["BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4", 0, PROGRAM, true],
  [
    "bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7kt5nd6y",
    1,
    PROGRAM + PROGRAM,
    false,
  ],
  ["BC1SW50QGDZ25J", 16, "751e", true],
  [
    "bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs",
    2,
    "751e76e8199196d454941c45d1b3a323",
    true,
  ],
  [
    "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
    1,
    "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    true,
  ],
];

test("reads and writes the valid BIP173 and BIP350 addresses", () => {
  for (const [address, version, program, watchable] of segwitVectors) {
    assert.deepEqual(
      decodeSegwitAddress(address),
      { version, program: hex(program) },
      address
    );
    assert.equal(encodeSegwitAddress(version, hex(program)), address.toLowerCase());
    assert.equal(isAddress(address), watchable, address);
  }
});

// The invalid addresses in both BIPs, then the BIP173 addresses that BIP350 made
// invalid by moving version 1 and up to Bech32m, then the valid testnet ones
const refusedAddresses = `
  tc1qw508d6qejxtdg4y5r3zarvary0c5xw7kg3g4ty
  bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5
  BC13W508D6QEJXTDG4Y5R3ZARVARY0C5XW7KN40WF2
  bc1rw5uspcuh
  bc10w508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7kw5rljs90
  BC1QR508D6QEJXTDG4Y5R3ZARVARYV98GJ9P
  tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sL5k7
  bc1zw508d6qejxtdg4y5r3zarvaryvqyzf3du
  tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3pjxtptv
  bc1gmk9yu
  tc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq5zuyut
  bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd
  tb1z0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqglt7rf
  BC1S0XLXVLHEMJA6C4DQV22UAPCTQUPFHLXM9H8Z3K2E72Q4K9HCZ7VQ54WELL
  bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh
  tb1q0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq24jc47
  bc1p38j9r5y49hruaue7wxjce0updqjuyyx0kh56v8s25huc6995vvpql3jow4
  BC130XLXVLHEMJA6C4DQV22UAPCTQUPFHLXM9H8Z3K2E72Q4K9HCZ7VQ7ZWS8R
  bc1pw5dgrnzv
  bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v8n0nx0muaewav253zgeav
  tb1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq47Zagq
  bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v07qwwzcrf
  tb1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vpggkg4j

  bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7k7grplx
  BC1SW50QA3JX3S
  bc1zw508d6qejxtdg4y5r3zarvaryvg6kdaj

  tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7
  tb1qqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesrxh6hy
  tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c
`
  .trim()
  .split(/\s+/);

test("refuses the invalid BIP173 and BIP350 addresses", () => {
  assert.equal(refusedAddresses.length, 29);
  for (const address of refusedAddresses) {
    assert.equal(decodeSegwitAddress(address), null, address);
    assert.equal(isAddress(address), false, address);
  }
});

test("refuses text that is not an address", () => {
  const texts = ["", "1", "bc1", "0OIl", "1".repeat(25), "2Mww8dCYPUpKHofjgcXcBCEGmniw9CoaiD2"];
  for (const text of [...texts, derivations[0][0]]) {
    assert.equal(isAddress(text), false, text);
  }
});

test("refuses multisig scripts that it cannot build", () => {
  const pubkey = parseExtendedPublicKey(derivations[0][0]).publicKey;
  for (const [threshold, count] of [[0, 2], [3, 2], [1, 0], [2, 17], [NaN, 2]]) {
    assert.throws(
      () => multiScript(threshold, Array(count).fill(pubkey)),
      /A multisig needs 1 to 16 keys/
    );
  }
  // 15 compressed keys are the most that fit in a P2SH script of 520 bytes
  const type = "p2sh";
  assert.ok(scriptAddress({ type, threshold: 15, pubkeys: Array(15).fill(pubkey) }));
  assert.throws(
    () => scriptAddress({ type, threshold: 1, pubkeys: Array(16).fill(pubkey) }),
    /larger than 520 bytes/
  );
});

// Recorded from bip32 4.0.0, bitcoinjs-lib 6.1.10 and bs58check 4.0.0.
// The note in test-data/bitcoin-reference.json says how. Forty rounds is one
// run of the old random comparison; the edges are the indexes and sizes a
// single run can miss. Do not replace an expected value with this module's output.
test("matches the recorded reference on keys, children and every address type", () => {
  assert.equal(reference.rounds.length, 40);
  assert.match(reference.note, /bip32 4\.0\.0/);
  assert.match(reference.note, /bitcoinjs-lib 6\.1\.10/);
  assert.match(reference.note, /bs58check 4\.0\.0/);
  const seen = new Set();
  for (const [roundIndex, round] of reference.rounds.entries()) {
    const context = `round ${roundIndex}`;
    assert.equal(round.seeds.length, 16, context);
    assert.equal(round.accounts.length, 16, context);
    const payload = base58checkDecode(round.accounts[0]);
    assert.equal(payload.toString("hex"), round.payload, context);
    for (const [version, key] of Object.entries(round.versions)) {
      const data = Buffer.concat([hex(version), payload.subarray(4)]);
      assert.equal(base58checkEncode(data), key, `${version} ${context}`);
      const parsed = parseExtendedPublicKey(key);
      assert.equal(parsed.chainCode.toString("hex"), round.chainCode, context);
      assert.equal(parsed.publicKey.toString("hex"), round.publicKey, context);
      seen.add(version);
    }
    round.accounts.forEach((parent, index) => {
      const parsed = parseExtendedPublicKey(parent);
      const child = deriveChild(deriveChild(parsed, 0), round.index);
      assert.equal(child.publicKey.toString("hex"), round.children[index].publicKey, context);
      assert.equal(child.chainCode.toString("hex"), round.children[index].chainCode, context);
    });
    const pubkeys = round.children.map((child) => hex(child.publicKey));
    for (const [type, address] of Object.entries(round.addresses)) {
      assert.equal(scriptAddress({ type, pubkeys }), address, `${type} ${context}`);
      seen.add(type);
    }
    for (const [type, item] of Object.entries(round.multisig)) {
      assert.equal(
        scriptAddress({
          type,
          pubkeys: pubkeys.slice(0, item.count),
          threshold: item.threshold,
        }),
        item.address,
        `${type} ${context}`
      );
      seen.add(type);
    }
    for (const item of round.segwit) {
      assert.equal(
        encodeSegwitAddress(item.version, hex(item.program)),
        item.address,
        context
      );
    }
    for (const [text, valid] of round.verdicts) {
      assert.equal(isAddress(text), valid, text);
    }
  }
  for (const type of ["p2pkh", "p2wpkh", "p2sh-p2wpkh", "p2tr", "p2sh", "p2wsh", "p2sh-p2wsh"]) {
    assert.ok(seen.has(type), type);
  }
  for (const version of ["0488b21e", "049d7cb2", "0295b43f", "04b24746", "02aa7ed3"]) {
    assert.ok(seen.has(version), version);
  }
});

test("matches the recorded base58check vectors, including leading zeros", () => {
  assert.equal(reference.base58check.length, 8 * 40);
  for (const [data, text] of reference.base58check) {
    const payload = hex(data);
    assert.equal(base58checkEncode(payload), text, data);
    assert.deepEqual(base58checkDecode(text), payload, data);
  }
});

test("matches recorded edge cases for child indexes, multisig size and segwit", () => {
  const { children, multisig, singles, segwit, damaged } = reference.edges;
  assert.deepEqual(
    children.map((item) => item.index),
    [0, 2 ** 31 - 1]
  );
  for (const item of children) {
    const parent = parseExtendedPublicKey(item.parent);
    const child = deriveChild(parent, item.index);
    assert.equal(child.publicKey.toString("hex"), item.publicKey, String(item.index));
    assert.equal(child.chainCode.toString("hex"), item.chainCode, String(item.index));
    const second = deriveChild(child, item.index);
    assert.equal(second.publicKey.toString("hex"), item.secondPublicKey, String(item.index));
    assert.equal(second.chainCode.toString("hex"), item.secondChainCode, String(item.index));
  }
  for (const item of singles) {
    assert.equal(
      scriptAddress({ type: item.type, pubkeys: [hex(item.pubkey)] }),
      item.address,
      item.type
    );
    assert.equal(isAddress(item.address), true, item.address);
  }
  const sizes = new Set();
  for (const item of multisig) {
    sizes.add(`${item.type}:${item.count}:${item.threshold}`);
    assert.equal(
      scriptAddress({
        type: item.type,
        pubkeys: item.pubkeys.map(hex),
        threshold: item.threshold,
      }),
      item.address,
      `${item.type} ${item.threshold} of ${item.count}`
    );
  }
  for (const label of ["p2sh:1:1", "p2sh:15:15", "p2wsh:16:16", "p2sh-p2wsh:16:16"]) {
    assert.ok(sizes.has(label), label);
  }
  const versions = new Set();
  for (const item of segwit) {
    versions.add(item.version);
    assert.equal(encodeSegwitAddress(item.version, hex(item.program)), item.address);
    assert.equal(isAddress(item.address), item.valid, item.address);
  }
  for (let version = 1; version <= 16; version++) assert.ok(versions.has(version), String(version));
  for (const kind of ["changed", "missing", "doubled", "swapped", "case", "upper"]) {
    assert.ok(damaged.some((item) => item.kind === kind), kind);
  }
  for (const item of damaged) assert.equal(isAddress(item.text), item.valid, item.text);
});
