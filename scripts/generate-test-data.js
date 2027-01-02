// scripts/generate-test-data.js

// Must stay first: server modules load the database at import time, so this
// points DATA_DIR at a temporary directory before any of them run.
import "../tests/unit/setup-data-dir.js";

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import logger from "../server/lib/logger.js";
import { deriveAddresses } from "../server/lib/descriptors.js";
import { deriveExtendedKeyAddresses } from "../server/lib/deriveExtendedKeyAddresses.js";
import { generated } from "../test-data/fixed-keys.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The extended keys used to be derived here from fixed seeds with bip32.
// test-data/fixed-keys.js holds those keys. Addresses below still come from
// this server's own derivation.

function generateTestKeys() {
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

  return { ...generated, derivationPaths };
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
