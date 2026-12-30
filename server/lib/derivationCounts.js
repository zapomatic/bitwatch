// The settings that decide which addresses an extended key or descriptor derives
const COUNTS = {
  initialAddresses: { label: "Initial Addresses", min: 1, fallback: 5 },
  skip: { label: "Skip", min: 0, fallback: 0 },
  gapLimit: { label: "Gap Limit", min: 0, fallback: 2 },
};

const isValid = (value, min) => Number.isSafeInteger(value) && value >= min;

// The counts to store: from the request, else the saved entry, else the default.
// Earlier versions could save a count that is out of range; that one is not reused.
export const resolveCounts = (data, existing) =>
  Object.fromEntries(
    Object.entries(COUNTS).map(([field, { min, fallback }]) => {
      const saved = existing?.[field];
      return [field, data[field] ?? (isValid(saved, min) ? saved : fallback)];
    })
  );

// What to tell the user about counts that cannot be used, or null
export const countsError = (counts) => {
  const invalid = Object.entries(COUNTS).find(
    ([field, { min }]) => !isValid(counts[field], min)
  );
  if (!invalid) return null;
  const [, { label, min }] = invalid;
  return `${label} must be a whole number of ${min} or more`;
};
