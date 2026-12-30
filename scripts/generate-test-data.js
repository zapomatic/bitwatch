// scripts/generate-test-data.js

// Must stay first: server modules load the database at import time, so this
// points DATA_DIR at a temporary directory before any of them run.
import "../tests/unit/setup-data-dir.js";

import { BIP32Factory } from "bip32";
import * as ecc from "tiny-secp256k1";
import * as bitcoin from "bitcoinjs-lib";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import logger from "../server/lib/logger.js";
import { deriveAddresses } from "../server/lib/descriptors.js";
import { deriveExtendedKeyAddresses } from "../server/lib/deriveExtendedKeyAddresses.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bip32 = BIP32Factory(ecc);

// --- NETWORK SETUP ---------------------------------------------------------

const networks = {
  xpub: {
    ...bitcoin.networks.bitcoin,
    bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  },
  ypub: {
    ...bitcoin.networks.bitcoin,
    bip32: { public: 0x049d7cb2, private: 0x049d7878 },
  },
  Ypub: {
    ...bitcoin.networks.bitcoin,
    bip32: { public: 0x0295b43f, private: 0x0295b005 },
  },
  zpub: {
    ...bitcoin.networks.bitcoin,
    bip32: { public: 0x04b24746, private: 0x04b2430c },
  },
  Zpub: {
    ...bitcoin.networks.bitcoin,
    bip32: { public: 0x02aa7ed3, private: 0x02aa7a99 },
  },
};

// --- YOUR EXISTING EXTENDED KEY GENERATION -------------------------------
// [unchanged]

// --- BUILD TEST-DATA ------------------------------------------------------
// [unchanged]

function generateTestKeys() {
  // seeds
  const seeds = {
    xpub: Buffer.from(
      "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
      "hex"
    ),
    ypub: Buffer.from(
      "1112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30",
      "hex"
    ),
    zpub: Buffer.from(
      "22232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f4041",
      "hex"
    ),
    desc_xpub: Buffer.from(
      "333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f5051",
      "hex"
    ),
    desc_xpub2: Buffer.from(
      "666768696a6b6c6d6e6f707172737475767778797a7b7c7d7e7f8081828384",
      "hex"
    ),
    desc_ypub: Buffer.from(
      "4445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f606162",
      "hex"
    ),
    desc_Ypub: Buffer.from(
      "999a9b9c9d9e9fa0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7",
      "hex"
    ),
    desc_zpub: Buffer.from(
      "55565758595a5b5c5d5e5f606162636465666768696a6b6c6d6e6f70717273",
      "hex"
    ),
    desc_Zpub: Buffer.from(
      "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899",
      "hex"
    ),
  };

  // roots
  const roots = {
    xpub: bip32.fromSeed(seeds.xpub, networks.xpub),
    ypub: bip32.fromSeed(seeds.ypub, networks.ypub),
    zpub: bip32.fromSeed(seeds.zpub, networks.zpub),
    desc_xpub: bip32.fromSeed(seeds.desc_xpub, networks.xpub),
    desc_xpub2: bip32.fromSeed(seeds.desc_xpub2, networks.xpub),
    desc_ypub: bip32.fromSeed(seeds.desc_ypub, networks.ypub),
    desc_Ypub: bip32.fromSeed(seeds.desc_Ypub, networks.Ypub),
    desc_zpub: bip32.fromSeed(seeds.desc_zpub, networks.zpub),
    desc_Zpub: bip32.fromSeed(seeds.desc_Zpub, networks.Zpub),
  };

  // derivation paths
  const derivationPaths = {
    xpub: {
      receive: "m/44/0/0",
      change: "m/44/0/1",
      test: "m/44/0/2",
    },
    ypub: {
      receive: "m/49/0/0",
      change: "m/49/0/1",
      test: "m/49/0/2",
    },
    zpub: {
      receive: "m/84/0/0",
      change: "m/84/0/1",
      test: "m/84/0/2",
    },
    Ypub: {
      receive: "m/49/0/0",
      change: "m/49/0/1",
      test: "m/49/0/2",
    },
    Zpub: {
      receive: "m/84/0/0",
      change: "m/84/0/1",
      test: "m/84/0/2",
    },
  };

  // neuter & toBase58
  const xpub1 = roots.xpub
    .derivePath(derivationPaths.xpub.receive)
    .neutered()
    .toBase58();
  const ypub1 = roots.ypub
    .derivePath(derivationPaths.ypub.receive)
    .neutered()
    .toBase58();
  const zpub1 = roots.zpub
    .derivePath(derivationPaths.zpub.receive)
    .neutered()
    .toBase58();
  const hardenedAccountXpub = roots.xpub
    .derivePath("m/84'/0'/0'")
    .neutered()
    .toBase58();
  const desc_x = roots.desc_xpub
    .derivePath(derivationPaths.xpub.receive)
    .neutered()
    .toBase58();
  const desc_x2 = roots.desc_xpub2
    .derivePath(derivationPaths.xpub.receive)
    .neutered()
    .toBase58();
  const desc_y = roots.desc_ypub
    .derivePath(derivationPaths.ypub.receive)
    .neutered()
    .toBase58();
  const desc_Y = roots.desc_Ypub
    .derivePath(derivationPaths.Ypub.receive)
    .neutered()
    .toBase58();
  const desc_z = roots.desc_zpub
    .derivePath(derivationPaths.zpub.receive)
    .neutered()
    .toBase58();
  const desc_Z = roots.desc_Zpub
    .derivePath(derivationPaths.Zpub.receive)
    .neutered()
    .toBase58();

  return {
    xpub1,
    ypub1,
    zpub1,
    hardenedAccountXpub,
    desc_xpub: desc_x,
    desc_xpub2: desc_x2,
    desc_ypub: desc_y,
    desc_Ypub: desc_Y,
    desc_zpub: desc_z,
    desc_Zpub: desc_Z,
    derivationPaths,
  };
}

// Field order of the addresses stored in keys.json
const toFixture = (addresses) =>
  addresses.map(({ address, index }) => ({ index, address }));

const deriveFromKey = (key, derivationPath) =>
  toFixture(deriveExtendedKeyAddresses({ key, derivationPath, count: 6 }));

function generateTestDescriptors(keys) {
  const M = keys;
  const descs = {
    xpubSingle: `pkh(${M.desc_xpub}/0/*)`,
    ypubSingle: `sh(wpkh(${M.desc_ypub}/0/*))`,
    zpubSingle: `wpkh(${M.desc_zpub}/0/*)`,
    taprootSingle: `tr(${M.desc_xpub2}/0/*)`,
    multiSig: `wsh(multi(2,${M.desc_xpub}/0/*,${M.desc_xpub}/1/*))`,
    sortedMulti: `wsh(sortedmulti(2,${M.desc_xpub2}/0/*,${M.desc_xpub}/0/*))`,
    mixedKeys: `wsh(multi(2,${M.desc_ypub}/0/*,${M.desc_zpub}/0/*))`,
    mixedKeysY: `sh(wsh(multi(2,${M.desc_Ypub}/0/*,${M.desc_Zpub}/0/*)))`,
  };

  return Object.fromEntries(
    Object.entries(descs).map(([name, d]) => [
      name,
      {
        key: d,
        addresses: toFixture(deriveAddresses(d, 0, 6).data),
      },
    ])
  );
}

function generateTestData() {
  const keys = generateTestKeys();
  const out = { extendedKeys: {}, descriptors: {} };

  // extended
  for (const [name, val] of Object.entries(keys)) {
    if (
      name === "derivationPaths" ||
      name === "hardenedAccountXpub" ||
      name.startsWith("desc_")
    )
      continue;

    const keyType = name.startsWith("ypub")
      ? "ypub"
      : name.startsWith("zpub")
      ? "zpub"
      : "xpub";

    const derivationPath = keys.derivationPaths[keyType].receive;

    out.extendedKeys[name] = {
      key: val,
      type: keyType,
      derivationPath,
      addresses: deriveFromKey(val, derivationPath),
    };
  }

  const hardenedOriginPath = "m/84'/0'/0'";
  out.extendedKeys.hardenedAccountXpub = {
    key: keys.hardenedAccountXpub,
    type: "HARDENED XPUB",
    derivationPath: hardenedOriginPath,
    addresses: deriveFromKey(keys.hardenedAccountXpub, hardenedOriginPath),
  };

  // descriptors
  out.descriptors = generateTestDescriptors(keys);
  return out;
}

// --- MAIN -----------------------------------------------------------------
(async () => {
  logger.info("Generating test data…");
  try {
    const data = generateTestData();
    data.plain = { zapomatic: "bc1q67csgqm9muhynyd864tj2p48g8gachyg2nwara" };
    const fp = path.join(__dirname, "../test-data/keys.json");
    await fs.mkdir(path.dirname(fp), { recursive: true });
    await fs.writeFile(fp, JSON.stringify(data, null, 2));
    logger.info(`✓ Test data written to ${fp}`);
  } catch (e) {
    console.error("Fatal error in data generation:", e);
    console.error(e.stack);
    process.exit(1);
  }
})();
