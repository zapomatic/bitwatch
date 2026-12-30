import { isDeepStrictEqual } from "node:util";
import hasAddressActivity from "./hasAddressActivity.js";

export default function reconcileDerivedAddresses({
  existing,
  name,
  previousMonitor,
  monitor,
  derived,
  keepTrailing,
  keepUnindexed,
}) {
  const monitorChanged = !isDeepStrictEqual(previousMonitor, monitor);
  const updateAddress = (record) => ({
    ...record,
    name:
      record.name === `${existing.name} ${record.index}`
        ? `${name} ${record.index}`
        : record.name,
    ...(monitorChanged && { monitor: { ...monitor } }),
  });

  if (!derived) {
    return existing.addresses.map(updateAddress);
  }

  const existingByAddress = Map.groupBy(
    existing.addresses,
    (addr) => addr.address
  );
  const derivedByAddress = Map.groupBy(derived, (addr) => addr.address);
  const addresses = derived.map(({ address, index }) => {
    const matches = existingByAddress.get(address);
    // A descriptor without a wildcard can reuse the same address at several indices.
    const existingAddress =
      matches?.find((addr) => addr.index === index) ??
      (matches?.length === 1 && derivedByAddress.get(address).length === 1
        ? matches[0]
        : undefined);
    if (existingAddress) return updateAddress(existingAddress);

    return {
      address,
      name: `${name} ${index}`,
      index,
      expect: {
        chain_in: 0,
        chain_out: 0,
        mempool_in: 0,
        mempool_out: 0,
      },
      monitor: { ...monitor },
      actual: null,
      error: false,
      errorMessage: null,
    };
  });

  if (keepTrailing) {
    // Growing the initial range should keep existing addresses beyond that range.
    const lastIndex = derived.at(-1)?.index;
    addresses.push(
      ...existing.addresses.filter((addr) => addr.index > lastIndex).map(updateAddress)
    );
  }

  if (keepUnindexed) {
    // A used record without an index cannot be placed in the range, so it stays.
    addresses.push(
      ...existing.addresses
        .filter(
          (addr) =>
            !Number.isInteger(addr.index) &&
            !derivedByAddress.has(addr.address) &&
            hasAddressActivity(addr)
        )
        .map(updateAddress)
    );
  }

  return addresses;
}
