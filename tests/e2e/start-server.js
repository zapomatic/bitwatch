import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-e2e-"));
process.env.DATA_DIR = dataDir;

process.on("exit", () => rmSync(dataDir, { recursive: true, force: true }));
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

await import("../../server/index.js");
