import { descriptorKeysError } from "./descriptors.js";
import { singleKeyError } from "./extendedKeyUtils.js";

// Why a saved extended key or descriptor must be replaced, or null. Earlier versions
// accepted such keys, so they can still be in the database.
export default (item) => {
  if (item?.key) return singleKeyError(item.key);
  if (item?.descriptor) return descriptorKeysError(item.descriptor);
  return null;
};
