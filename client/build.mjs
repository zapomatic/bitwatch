// `node build.mjs` writes the production client to ./build.
// `node build.mjs --serve <port>` serves a development copy on 127.0.0.1,
// rebuilding and reloading the page on changes under src/.
// With --no-reload it serves a one-off build from a temporary directory, so it
// can run beside `npm run dev` in the same checkout.
/* global console, process, URL */
import { context } from "esbuild";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const { values: args } = parseArgs({
  options: {
    serve: { type: "string" },
    // The e2e tests wait for an idle network, which the reload stream prevents
    "no-reload": { type: "boolean" },
  },
});
const dev = args.serve !== undefined;
const oneOff = dev && args["no-reload"];

const temporaryOut = () => {
  // Resolved because the macOS temporary directory is behind a symlink
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "bitwatch-client-e2e-")));
  process.on("exit", () =>
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  );
  // A signal skips the exit handler unless it is turned into an exit
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => process.exit(0));
  }
  return dir;
};

const out = oneOff ? temporaryOut() : at(dev ? "./.dev" : "./build");

const writeHtml = {
  name: "html",
  setup: (build) =>
    build.onEnd(async ({ errors, metafile }) => {
      if (errors.length) return;
      const [script, { cssBundle }] = Object.entries(metafile.outputs).find(
        ([, output]) => output.entryPoint
      );
      let tags =
        `<link rel="stylesheet" href="/static/${basename(cssBundle)}">` +
        `<script defer src="/static/${basename(script)}"></script>`;
      if (dev && !oneOff) {
        tags += `<script>new EventSource("/esbuild").addEventListener("change", () => location.reload())</script>`;
      }
      const html = await readFile(at("./public/index.html"), "utf8");
      await writeFile(
        `${out}/index.html`,
        html.replaceAll("%PUBLIC_URL%", "").replace("</head>", `${tags}</head>`)
      );
    }),
};

if (!oneOff) await rm(out, { recursive: true, force: true });
await cp(at("./public"), out, { recursive: true });

const ctx = await context({
  absWorkingDir: at("."),
  entryPoints: ["src/index.js"],
  outdir: `${out}/static`,
  entryNames: dev ? "[name]" : "[name].[hash]",
  assetNames: "[name].[hash]",
  bundle: true,
  minify: !dev,
  sourcemap: true,
  metafile: true,
  target: "es2020",
  jsx: "automatic",
  loader: { ".js": "jsx", ".woff": "file", ".woff2": "file" },
  define: {
    "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
  },
  plugins: [writeHtml],
});

if (dev) {
  // A source error is printed by esbuild; keep serving so that fixing it recovers.
  // Without reload (the e2e tests) nobody will fix it, so fail before serving.
  await ctx.rebuild().catch(async () => {
    if (!oneOff) return;
    await ctx.dispose();
    process.exit(1);
  });
  if (!oneOff) await ctx.watch();
  const { port } = await ctx.serve({
    host: "127.0.0.1",
    port: Number(args.serve),
    servedir: out,
    fallback: `${out}/index.html`,
  });
  console.log(`Serving the client on http://localhost:${port}`);
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
