import getGap from "./getGap.js";

// How many addresses to derive from skip when an entry's counts change: the
// requested number, widened to reach the gap limit past the last used address.
// The range stays contiguous, so no index is left unmonitored.
export default ({ addresses, count, skip, gapLimit }) => {
  const { lastUsedIndex } = getGap(
    addresses.filter((addr) => addr.index >= skip)
  );
  return lastUsedIndex === -1
    ? count
    : Math.max(count, lastUsedIndex + gapLimit - skip + 1);
};
