import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { BIP32Factory } from "bip32";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-taproot-"));
process.env.DATA_DIR = dataDir; // must be set before memory.js loads
const { deriveExtendedKeyAddresses } = await import(
  "../../server/lib/deriveExtendedKeyAddresses.js"
);
const { deriveAddress } = await import("../../server/lib/descriptors.js");
const { default: repairTaprootAddresses } = await import(
  "../../server/lib/repairTaprootAddresses.js"
);
const { default: importCollections } = await import(
  "../../server/io/importCollections.js"
);
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

// Every address literal below is published for the seed "abandon ... about":
// BIP84 and BIP86 test vectors, and the SLIP-0132 ones for BIP44 and BIP49
// (the BIP49 document only covers testnet). Never regenerate them from this code.
const XPUB_44 =
  "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
const YPUB_49 =
  "ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP";
const ZPUB_84 =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const XPUB_86 =
  "xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ";
const TAPROOT = [
  "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr",
  "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh",
];
const TAPROOT_CHANGE =
  "bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7";

// What earlier versions stored: the BIP86 internal key used as output key.
// The first is quoted from issue #77, the second encodes BIP86's internal_key.
const OLD_TAPROOT = [
  "bc1pej9yh3jd39aam30mctm8paaghg9nsemezpk0zg3udlza0nt0cy2sqvps98",
  bitcoin.address.toBech32(
    Buffer.from(
      "83dfe85a3151d2517290da461fe2815591ef69f2b18a2ce63f01697a8b313145",
      "hex"
    ),
    1,
    "bc"
  ),
];

const vectors = [
  {
    bip: 44,
    key: XPUB_44,
    wrap: (key) => `pkh(${key}/0/*)`,
    address: "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA",
  },
  {
    bip: 49,
    key: YPUB_49,
    wrap: (key) => `sh(wpkh(${key}/0/*))`,
    address: "37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf",
  },
  {
    bip: 84,
    key: ZPUB_84,
    wrap: (key) => `wpkh(${key}/0/*)`,
    address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
  },
  {
    bip: 86,
    key: XPUB_86,
    wrap: (key) => `tr(${key}/0/*)`,
    address: TAPROOT[0],
  },
];

for (const { bip, key, wrap, address } of vectors) {
  test(`derives the BIP${bip} vector from an extended key and a descriptor`, () => {
    const [derived] = deriveExtendedKeyAddresses({
      key,
      derivationPath: `m/${bip}'/0'/0'/0`,
      count: 1,
    });
    assert.equal(derived.address, address);
    assert.equal(deriveAddress(wrap(key), 0).address, address);
  });
}

test("derives the other BIP86 receive and change vectors", () => {
  assert.equal(deriveAddress(`tr(${XPUB_86}/0/*)`, 1).address, TAPROOT[1]);
  assert.equal(deriveAddress(`tr(${XPUB_86}/1/*)`, 0).address, TAPROOT_CHANGE);
});

test("nests multisig inside both P2WSH and P2SH for sh(wsh(multi))", () => {
  // sh(wsh(multi)) must not collapse into sh(multi)
  const keys = `1,${XPUB_44}/0/*,${XPUB_44}/1/*`;
  assert.notEqual(
    deriveAddress(`sh(wsh(multi(${keys})))`, 0).address,
    deriveAddress(`sh(multi(${keys}))`, 0).address
  );
  assert.throws(
    () => deriveAddress(`wpkh(multi(${keys}))`, 0),
    /Unsupported multisig wrapper/
  );
});

const monitor = {
  chain_in: "alert",
  chain_out: "alert",
  mempool_in: "auto-accept",
  mempool_out: "alert",
};
const record = (address, index) => ({
  address,
  index,
  name: `cold storage ${index}`,
  expect: { chain_in: 5, chain_out: 4, mempool_in: 3, mempool_out: 2 },
  actual: { chain_in: 5 },
  alerted: { chain_in: true },
  monitor,
  notify: { chatId: "7" },
  trackWebsocket: true,
});
const repairedRecord = (address, index) => ({
  ...record(address, index),
  expect: { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 },
  actual: null,
  alerted: undefined,
  error: false,
  errorMessage: null,
});

test("repairs only addresses that are the old derivation of the same entry", () => {
  const untouched = () => [
    // already correct
    record(TAPROOT[0], 0),
    // old form of a different index
    record(OLD_TAPROOT[0], 1),
    // not Taproot
    record("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", 2),
  ];
  const extendedKey = (name, addresses, extra) => ({
    name,
    key: XPUB_86,
    derivationPath: "m/86'/0'/0'/0",
    addresses,
    ...extra,
  });
  const collections = {
    Wallet: {
      // Addresses typed in by the user have no derivation to prove
      addresses: [record(OLD_TAPROOT[0])],
      extendedKeys: [
        extendedKey("broken", [record(OLD_TAPROOT[0], 0)], { key: "xpubbad" }),
        extendedKey("good", [
          record(OLD_TAPROOT[0], 0),
          record(OLD_TAPROOT[1], 1),
        ]),
        extendedKey("kept", untouched()),
        extendedKey("change", [record(OLD_TAPROOT[0], 0)], {
          derivationPath: "m/86'/0'/0'/1",
        }),
      ],
      descriptors: [
        {
          name: "tr",
          descriptor: `tr(${XPUB_86}/0/*)`,
          addresses: [record(OLD_TAPROOT[1], 1)],
        },
      ],
    },
  };
  const { Wallet } = collections;

  assert.equal(repairTaprootAddresses(collections), 3);
  assert.deepEqual(Wallet.extendedKeys[1].addresses, [
    repairedRecord(TAPROOT[0], 0),
    repairedRecord(TAPROOT[1], 1),
  ]);
  assert.deepEqual(Wallet.descriptors[0].addresses, [
    repairedRecord(TAPROOT[1], 1),
  ]);
  assert.deepEqual(Wallet.extendedKeys[2].addresses, untouched());
  for (const unchanged of [
    Wallet.addresses[0],
    Wallet.extendedKeys[0].addresses[0],
    Wallet.extendedKeys[3].addresses[0],
  ]) {
    assert.equal(unchanged.address, OLD_TAPROOT[0]);
  }

  assert.equal(repairTaprootAddresses(collections), 0);
});

test("repairs a saved Taproot descriptor without a wildcard", () => {
  bitcoin.initEccLib(ecc);
  const node = BIP32Factory(ecc).fromBase58(XPUB_86).derive(0);
  const internalPubkey = Buffer.from(node.publicKey.subarray(1));
  const old = bitcoin.address.toBech32(internalPubkey, 1, "bc");
  const { address } = bitcoin.payments.p2tr({ internalPubkey });
  const desc = {
    name: "tr",
    descriptor: `tr(${XPUB_86}/0)`,
    addresses: [record(old, 0), record(old, 1)],
  };

  assert.equal(repairTaprootAddresses({ Wallet: { descriptors: [desc] } }), 2);
  assert.deepEqual(desc.addresses, [
    repairedRecord(address, 0),
    repairedRecord(address, 1),
  ]);
});

const oldCollections = () => ({
  Wallet: {
    addresses: [],
    descriptors: [
      {
        name: "tr",
        descriptor: `tr(${XPUB_86}/0/*)`,
        monitor,
        addresses: [record(OLD_TAPROOT[0], 0)],
      },
    ],
  },
});

const assertRepairedOnDisk = (dir) => {
  const db = JSON.parse(fs.readFileSync(path.join(dir, "db.json"), "utf8"));
  const [saved] = db.collections.Wallet.descriptors[0].addresses;
  assert.equal(saved.address, TAPROOT[0]);
  assert.equal(saved.name, "cold storage 0");
  assert.deepEqual(saved.monitor, monitor);
  assert.deepEqual(saved.notify, { chatId: "7" });
  assert.equal(saved.trackWebsocket, true);
  assert.equal(saved.expect.chain_in, 0);
  assert.equal(saved.alerted, undefined);
};

test("repairs addresses in an imported backup", async () => {
  await importCollections({
    data: { collections: oldCollections() },
    io: { emit() {} },
  });
  assertRepairedOnDisk(dataDir);
});

test("repairs db.json when the server starts", { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-repair-"));
  fs.writeFileSync(
    path.join(dir, "db.json"),
    JSON.stringify({
      collections: oldCollections(),
      monitor,
      api: "http://127.0.0.1:9",
      apiDelay: 5000,
      apiParallelLimit: 1,
      interval: 600000,
    })
  );
  const server = spawn(process.execPath, ["server/index.js"], {
    env: { ...process.env, NODE_ENV: "test", PORT: "0", DATA_DIR: dir },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => {
    server.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let output = "";
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("Server listening")) resolve();
    });
    server.once("exit", () => reject(new Error("server exited early")));
  });

  assert.match(output, /Repaired 1 Taproot address record/);
  assertRepairedOnDisk(dir);
});
