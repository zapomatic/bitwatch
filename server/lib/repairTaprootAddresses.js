import logger from "./logger.js";
import { tweakTaprootAddress } from "./scriptAddress.js";
import { deriveExtendedKeyAddresses } from "./deriveExtendedKeyAddresses.js";
import { deriveAddress } from "./descriptors.js";

// Returns index -> address for the stored indices of an extended key
const deriveStored = ({ key, derivationPath }, records) => {
  const indices = records.map(({ index }) => index).filter(Number.isInteger);
  if (!indices.length) return new Map();
  const startIndex = Math.min(...indices);
  const derived = deriveExtendedKeyAddresses({
    key,
    derivationPath,
    startIndex,
    count: Math.max(...indices) - startIndex + 1,
  });
  return new Map(derived?.map(({ index, address }) => [index, address]));
};

// Earlier versions saved Taproot addresses without the BIP341 tweak. Replace
// those and nothing else: tweaking the stored address must give exactly what the
// same key or descriptor derives at the same index, which also makes this safe
// to run again. Updates `collections` and returns how many records changed.
export default function repairTaprootAddresses(collections) {
  let repaired = 0;

  const repair = (record, expected) => {
    const address = tweakTaprootAddress(record.address);
    if (!address || address !== expected) return;
    Object.assign(record, {
      address,
      expect: { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 },
      actual: null,
      alerted: undefined,
      error: false,
      errorMessage: null,
    });
    repaired++;
  };

  // One entry that cannot be derived must not stop the server or the others
  const check = (collectionName, item, repairItem) => {
    try {
      const records = item.addresses.filter(({ address }) =>
        tweakTaprootAddress(address)
      );
      if (records.length) repairItem(records);
    } catch (error) {
      logger.error(
        `Could not check Taproot addresses of ${collectionName}/${item.name}: ${error.message}`
      );
    }
  };

  for (const [collectionName, collection] of Object.entries(collections)) {
    for (const extKey of collection.extendedKeys ?? []) {
      check(collectionName, extKey, (records) => {
        const derived = deriveStored(extKey, records);
        records.forEach((record) => repair(record, derived.get(record.index)));
      });
    }
    for (const desc of collection.descriptors ?? []) {
      check(collectionName, desc, (records) => {
        records.forEach((record) =>
          repair(record, deriveAddress(desc.descriptor, record.index).address)
        );
      });
    }
  }

  if (repaired) {
    logger.warning(
      `Repaired ${repaired} Taproot address record(s) that an earlier version derived wrongly`
    );
  }
  return repaired;
}
