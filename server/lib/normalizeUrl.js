// A base URL that paths can be appended to: trimmed, without trailing slashes
export default (value) => `${value ?? ""}`.trim().replace(/(?<!\/)\/+$/, "");

// The path of a URL with its trailing slashes removed, "" for the root
export const trimTrailingSlashes = (path) => path.replace(/\/+$/, "");
