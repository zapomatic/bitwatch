import { isIPv4 } from "node:net";

// There is no login, so only Bitwatch's own page may open a socket. Browsers
// always send Origin on a WebSocket handshake and pages cannot forge it or Host.
// Ports are ignored: in development and tests the page has its own.
// X-Forwarded-Host is not trusted: Umbrel's proxies pass Host through unchanged.
const hostnameOf = (url) => {
  try {
    return new globalThis.URL(url).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
};

// Names under these cannot be registered or pointed at a private address by an
// outside website. Router names such as fritz.box are left out: .box is public.
const PRIVATE_SUFFIXES = [
  ".local",
  ".localhost",
  ".lan",
  ".internal",
  ".home.arpa",
  ".onion",
  ".ts.net", // Tailscale
];

const allowedHosts = new Set(
  (process.env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .map((entry) => hostnameOf(entry.includes("://") ? entry : `http://${entry}`))
    .filter(Boolean)
);

// A website can point its own domain at this server (DNS rebinding), and then
// Origin and Host match. So a public domain has to be listed in ALLOWED_HOSTS.
export const isAllowedHost = (host) => {
  const hostname = hostnameOf(`http://${host}`);
  if (!hostname) return false;
  return (
    // Names without a dot, such as localhost or nas, and IPv6 addresses
    !hostname.includes(".") ||
    isIPv4(hostname) ||
    PRIVATE_SUFFIXES.some((suffix) => hostname.endsWith(suffix)) ||
    allowedHosts.has(hostname)
  );
};

export default ({ origin, host }) => {
  // Not a web page (scripts, command line tools)
  if (origin === undefined) return true;
  const hostname = hostnameOf(origin);
  // An opaque origin ("null", from sandboxed or local files) has no hostname
  return (
    hostname !== "" &&
    hostname === hostnameOf(`http://${host}`) &&
    isAllowedHost(host)
  );
};
