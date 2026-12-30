import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { pipeline } from "node:stream";
import { isAllowedHost } from "./isAllowedOrigin.js";

// Serves the built client. Unknown paths get index.html, for client-side routes.
const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
};

// Bitwatch has no login, so a page framed by another site could be clickjacked
const NO_FRAMING = {
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
};

const HOST_REFUSED = `Bitwatch does not accept this domain name.

If it is your own domain, add it to the ALLOWED_HOSTS environment variable and restart Bitwatch, for example:

ALLOWED_HOSTS=bitwatch.example.com
`;

// A regular file inside root, or null. Comparing real paths means a symlink
// cannot lead out of the folder.
const findFile = async (root, name) => {
  try {
    const [base, path] = await Promise.all([realpath(root), realpath(name)]);
    if (!path.startsWith(base + sep)) return null;
    const info = await stat(path);
    return info.isFile() ? { name, path, info } : null;
  } catch {
    return null;
  }
};

// Weak comparison: the W/ prefix does not matter
const isCached = (header = "", etag) =>
  header
    .split(",")
    .some((tag) => [etag, etag.slice(2), "*"].includes(tag.trim()));

export default (root) => async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.writeHead(405, { Allow: "GET, HEAD" }).end();
  }
  // The page could not connect from here, so say why. Health checks that use
  // HTTP/1.0 send no Host.
  const { host } = req.headers;
  if (host !== undefined && !isAllowedHost(host)) {
    return res
      .writeHead(403, { ...NO_FRAMING, "Content-Type": TYPES[".txt"] })
      .end(HOST_REFUSED);
  }
  let url;
  try {
    url = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    return res.writeHead(400).end();
  }
  if (url.includes("\0")) return res.writeHead(400).end();

  // A leading dot is a hidden file or a ".." step: neither is looked up
  const hidden = url.split(/[/\\]/).some((part) => part.startsWith("."));
  const file =
    (hidden ? null : await findFile(root, join(root, url))) ??
    (await findFile(root, join(root, "index.html")));
  if (!file) return res.writeHead(404).end();

  const { size, mtime } = file.info;
  const etag = `W/"${size.toString(16)}-${mtime.getTime().toString(16)}"`;
  const headers = {
    ETag: etag,
    "Last-Modified": mtime.toUTCString(),
    "Cache-Control": "public, max-age=0",
    ...NO_FRAMING,
  };
  if (isCached(req.headers["if-none-match"], etag)) {
    return res.writeHead(304, headers).end();
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": TYPES[extname(file.name)] || "application/octet-stream",
    "Content-Length": size,
  });
  if (req.method === "HEAD") return res.end();
  // pipeline also closes the file when the browser goes away mid-download
  pipeline(createReadStream(file.path), res, () => {});
};
