// True when the actual balance differs from the expected one in either
// direction. `scope` is "chain" or "mempool". Compared per direction because
// equal changes in and out cancel in a net balance.
export const hasUnacceptedChange = (address, scope) =>
  !!address.actual &&
  (address.actual[`${scope}_in`] !== address.expect?.[`${scope}_in`] ||
    address.actual[`${scope}_out`] !== address.expect?.[`${scope}_out`]);

// Also totals a single extended key or descriptor, which has only `addresses`.
export const calculateCollectionTotals = (collection) => {
  const totals = {
    chain_in: 0,
    chain_out: 0,
    mempool_in: 0,
    mempool_out: 0,
    expect_chain_in: 0,
    expect_chain_out: 0,
    expect_mempool_in: 0,
    expect_mempool_out: 0,
    hasError: false,
    hasPending: false,
    chainChanged: false,
    mempoolChanged: false,
  };

  let addressCount = 0;
  let firstError;
  const add = (addresses) => {
    for (const address of addresses || []) {
      addressCount += 1;
      // An errored address keeps its last balance and can still be accepted.
      totals.chainChanged ||= hasUnacceptedChange(address, "chain");
      totals.mempoolChanged ||= hasUnacceptedChange(address, "mempool");

      if (address.error) {
        firstError ??= address;
        totals.hasError = true;
      } else if (!address.actual) {
        totals.hasPending = true;
      } else {
        totals.chain_in += address.actual.chain_in || 0;
        totals.chain_out += address.actual.chain_out || 0;
        totals.mempool_in += address.actual.mempool_in || 0;
        totals.mempool_out += address.actual.mempool_out || 0;
        totals.expect_chain_in += address.expect?.chain_in || 0;
        totals.expect_chain_out += address.expect?.chain_out || 0;
        totals.expect_mempool_in += address.expect?.mempool_in || 0;
        totals.expect_mempool_out += address.expect?.mempool_out || 0;
      }
    }
  };

  add(collection.addresses);
  for (const key of collection.extendedKeys || []) add(key.addresses);
  for (const desc of collection.descriptors || []) add(desc.addresses);

  return {
    ...totals,
    addressCount,
    errorMessage: firstError?.errorMessage ?? null,
  };
};

// `next`, a freshly parsed watch list, with every part that equals its
// counterpart in `prev` replaced by that object, so memoized rows can skip it.
// Returns `prev` itself when nothing changed. Key and array order count: sort
// ties and Export follow them.
export const reuseUnchangedCollections = (prev, next) => {
  if (
    prev === next ||
    !prev ||
    !next ||
    typeof prev !== "object" ||
    typeof next !== "object" ||
    Array.isArray(prev) !== Array.isArray(next)
  ) {
    return next;
  }

  const prevKeys = Object.keys(prev);
  const keys = Object.keys(next);
  let unchanged = keys.length === prevKeys.length;
  const entries = keys.map((key, index) => {
    // A collection may be named "constructor" or "__proto__"
    const before = Object.hasOwn(prev, key) ? prev[key] : undefined;
    const value = reuseUnchangedCollections(before, next[key]);
    unchanged &&= prevKeys[index] === key && value === before;
    return [key, value];
  });

  if (unchanged) return prev;
  return Array.isArray(next)
    ? entries.map(([, value]) => value)
    : Object.fromEntries(entries);
};

// A copy of the watch list without what only describes the running server: the
// last fetched balances, their errors and the refresh queue.
export const stripEphemeral = (collections) => {
  const strip = (set) => ({
    ...set,
    addresses: (set.addresses || []).map(
      // eslint-disable-next-line no-unused-vars
      ({ actual, queued, error, errorMessage, ...address }) => address
    ),
  });

  return Object.fromEntries(
    Object.entries(collections).map(([name, collection]) => [
      name,
      {
        ...strip(collection),
        extendedKeys: collection.extendedKeys?.map(strip),
        descriptors: collection.descriptors?.map(strip),
      },
    ])
  );
};
