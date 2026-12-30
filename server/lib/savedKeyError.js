import { descriptorKeysError } from "./descriptors.js";
import { singleKeyError } from "./extendedKeyUtils.js";

// Why the addresses of a saved extended key or descriptor belong to no wallet, or
// null. Earlier versions accepted such keys, so they can still be in the database.
export default (item) => {
  if (item?.key) return singleKeyError(item.key);
  if (item?.descriptor) return descriptorKeysError(item.descriptor);
  return null;
};
