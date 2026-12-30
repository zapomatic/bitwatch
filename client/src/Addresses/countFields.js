import {
  DEFAULT_GAP_LIMIT,
  DEFAULT_INITIAL_ADDRESSES,
  DEFAULT_SKIP_ADDRESSES,
} from "../config.js";

// Limits match server/lib/derivationCounts.js
const COUNTS = {
  gapLimit: { label: "Gap Limit", min: 0, fallback: DEFAULT_GAP_LIMIT },
  initialAddresses: {
    label: "Initial Addresses",
    min: 1,
    fallback: DEFAULT_INITIAL_ADDRESSES,
  },
  skip: { label: "Skip", min: 0, fallback: DEFAULT_SKIP_ADDRESSES },
};

// The count inputs hold text, so that they can be cleared and retyped
export const countFields = (entry) =>
  Object.fromEntries(
    Object.entries(COUNTS).map(([field, { fallback }]) => [
      field,
      String(entry?.[field] ?? fallback),
    ])
  );

// The typed counts as numbers, or what to tell the user about the first bad one
export const parseCounts = (formData) => {
  const counts = {};
  for (const [field, { label, min }] of Object.entries(COUNTS)) {
    // Number("") is 0, so a blank field has to be caught before converting
    const value = formData[field].trim() ? Number(formData[field]) : NaN;
    if (!Number.isSafeInteger(value) || value < min) {
      return { error: `${label} must be a whole number of ${min} or more` };
    }
    counts[field] = value;
  }
  return { counts };
};
