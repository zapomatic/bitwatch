import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { dirname, extname, join, sep } from "node:path";
import { pipeline } from "node:stream";
import { constants, createBrotliCompress, createGzip } from "node:zlib";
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

const COMPRESSIBLE = new Set([".css", ".html", ".js", ".json", ".map", ".svg", ".txt", ".xml"]);

// In order of preference. Brotli's default quality is too slow to run per
// request on a Raspberry Pi.
const ENCODERS = {
  br: (size) =>
    createBrotliCompress({
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 4,
        [constants.BROTLI_PARAM_SIZE_HINT]: size,
      },
    }),
  gzip: () => createGzip(),
};

// The name esbuild gives a build file: <name>.<8 base32 characters>.<ext>
const HASHED = /\.[A-Z2-7]{8}\.[a-z0-9]+(\.map)?$/;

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
const findFile = async (realRoot, name) => {
  try {
    const [base, path] = await Promise.all([realRoot(), realpath(name)]);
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

// The first of ENCODERS that an Accept-Encoding header allows, if any
const pickEncoding = (header = "") => {
  const weights = {};
  for (const item of header.toLowerCase().split(",")) {
    const [coding, ...params] = item.split(";").map((part) => part.trim());
    const q = params.find((param) => param.startsWith("q="));
    weights[coding] = q ? Number(q.slice(2)) : 1;
  }
  return Object.keys(ENCODERS).find((name) => (weights[name] ?? weights["*"]) > 0);
};

const handle = async (root, realRoot, req, res) => {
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
    (hidden ? null : await findFile(realRoot, join(root, url))) ??
    (await findFile(realRoot, join(root, "index.html")));
  if (!file) return res.writeHead(404).end();

  const { size, mtime } = file.info;
  const extension = extname(file.name);
  const compressible = COMPRESSIBLE.has(extension) && size >= 1024;
  const encoding = compressible ? pickEncoding(req.headers["accept-encoding"]) : undefined;
  const suffix = encoding ? `-${encoding}` : "";
  const etag = `W/"${size.toString(16)}-${mtime.getTime().toString(16)}${suffix}"`;
  // From the file being served: a missing hashed file gets index.html
  const immutable = dirname(file.name) === join(root, "static") && HASHED.test(file.name);
  const headers = {
    ETag: etag,
    "Last-Modified": mtime.toUTCString(),
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=0",
    ...(compressible && { Vary: "Accept-Encoding" }),
    ...NO_FRAMING,
  };
  if (isCached(req.headers["if-none-match"], etag)) {
    return res.writeHead(304, headers).end();
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": TYPES[extension] || "application/octet-stream",
    ...(encoding ? { "Content-Encoding": encoding } : { "Content-Length": size }),
  });
  if (req.method === "HEAD") return res.end();
  // pipeline also closes the file when the browser goes away mid-download
  const compressor = encoding ? [ENCODERS[encoding](size)] : [];
  pipeline(createReadStream(file.path), ...compressor, res, () => {});
};

export default (root) => {
  // Kept once it resolves; a failure is retried, as the client may be built later
  let base;
  const realRoot = async () => (base ??= await realpath(root));
  return (req, res) => handle(root, realRoot, req, res);
};
