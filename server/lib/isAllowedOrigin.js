// There is no login, so only Bitwatch's own page may open a socket. Browsers
// always send Origin on a WebSocket handshake and pages cannot forge it or Host.
// Ports are ignored: in development and tests the page has its own.
// X-Forwarded-Host is not trusted: Umbrel's proxies pass Host through unchanged.
const hostnameOf = (url) => {
  try {
    return new globalThis.URL(url).hostname;
  } catch {
    return "";
  }
};

export default ({ origin, host }) => {
  // Not a web page (scripts, command line tools)
  if (origin === undefined) return true;
  const hostname = hostnameOf(origin);
  // An opaque origin ("null", from sandboxed or local files) has no hostname
  return hostname !== "" && hostname === hostnameOf(`http://${host}`);
};
