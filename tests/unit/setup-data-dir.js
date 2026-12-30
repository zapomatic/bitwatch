import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Node's test runner inherits env vars from its parent into each worker. Mark
// our generated value so every worker replaces it with its own directory.
const autoDataDir = process.env.BITWATCH_UNIT_AUTO_DATA_DIR === "1";

if (!process.env.DATA_DIR || autoDataDir) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bitwatch-unit-"));
  process.env.DATA_DIR = dataDir;
  process.env.BITWATCH_UNIT_AUTO_DATA_DIR = "1";

  process.once("exit", () => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
}
