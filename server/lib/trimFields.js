// Pasted values often carry spaces or newlines. Only strings are changed, so a
// missing or malformed field still fails the same checks.
export const trim = (value) =>
  typeof value === "string" ? value.trim() : value;

export const trimFields = (data, fields) => ({
  ...data,
  ...Object.fromEntries(
    fields
      .filter((field) => Object.hasOwn(data, field))
      .map((field) => [field, trim(data[field])])
  ),
});

// Entries saved by earlier versions may be untrimmed, and two may differ only by
// whitespace, so an exact match comes first
export const findStoredIndex = (entries, field, value) => {
  const exact = entries.findIndex((entry) => entry[field] === value);
  if (exact !== -1) return exact;
  return entries.findIndex((entry) => trim(entry[field]) === trim(value));
};
