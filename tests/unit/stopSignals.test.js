import "./setup-data-dir.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Run as process 1 in a container, Node ignores these signals unless the server
// handles them. Outside a container that shows up as death by signal.
for (const signal of ["SIGTERM", "SIGINT"]) {
  test(`server exits cleanly on ${signal}`, { timeout: 30000 }, async (t) => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "bitwatch-stop-"));
    const server = spawn(process.execPath, ["server/index.js"], {
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: "0",
        DATA_DIR: dataDir,
        MEMPOOL_API: "http://127.0.0.1:9",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(() => {
      server.kill("SIGKILL");
      rmSync(dataDir, { recursive: true, force: true });
    });

    const exited = new Promise((resolve) =>
      server.once("exit", (code, killedBy) => resolve({ code, killedBy }))
    );
    await new Promise((resolve, reject) => {
      server.stdout.on("data", (chunk) => {
        if (String(chunk).includes("Server listening")) resolve();
      });
      exited.then(() => reject(new Error("server exited before listening")));
    });

    server.kill(signal);
    assert.deepEqual(await exited, { code: 0, killedBy: null });
  });
}
