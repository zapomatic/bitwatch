import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../../client", import.meta.url));
const skip =
  !existsSync(join(client, "node_modules/esbuild")) &&
  "client dependencies are not installed";

test(
  "a broken client build stops the e2e server instead of serving",
  { skip },
  async (t) => {
    // A copy, because the build empties its output directory
    const copy = await mkdtemp(join(tmpdir(), "bitwatch-client-"));
    t.after(() => rm(copy, { recursive: true, force: true }));
    await cp(join(client, "build.mjs"), join(copy, "build.mjs"));
    await cp(join(client, "public"), join(copy, "public"), { recursive: true });
    await symlink(
      join(client, "node_modules"),
      join(copy, "node_modules"),
      "junction"
    );
    await mkdir(join(copy, "src"));
    await writeFile(join(copy, "src/index.js"), 'import "./missing.js";\n');

    // Serving would never exit, so the timeout is what catches that
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["build.mjs", "--serve", "0", "--no-reload"],
      { cwd: copy, encoding: "utf8", timeout: 30000 }
    );

    assert.equal(status, 1);
    assert.match(stderr, /Could not resolve "\.\/missing\.js"/);
    assert.doesNotMatch(stdout, /Serving/);
  }
);
