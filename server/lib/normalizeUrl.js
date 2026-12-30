// A base URL that paths can be appended to: trimmed, without trailing slashes
export default (value) => `${value ?? ""}`.trim().replace(/(?<!\/)\/+$/, "");
