import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../../client", import.meta.url));
const skip =
  !existsSync(join(client, "node_modules/esbuild")) &&
  "client dependencies are not installed";

// A copy of the client with its own sources, so the tests cannot touch the
// real client/.dev, and its own TMPDIR, so leftovers are easy to spot
const copyClient = async (t, files) => {
  const root = await mkdtemp(join(tmpdir(), "bitwatch-client-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const copy = join(root, "client");
  const temp = join(root, "tmp");
  await mkdir(temp);
  await cp(join(client, "build.mjs"), join(copy, "build.mjs"));
  await cp(join(client, "public"), join(copy, "public"), { recursive: true });
  await symlink(
    join(client, "node_modules"),
    join(copy, "node_modules"),
    "junction"
  );
  await mkdir(join(copy, "src"));
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(copy, "src", name), content);
  }
  return { copy, temp, env: { ...process.env, TMPDIR: temp } };
};

const serveArgs = ["build.mjs", "--serve", "0", "--no-reload"];

test(
  "a broken client build stops the e2e server instead of serving",
  { skip },
  async (t) => {
    const { copy, temp, env } = await copyClient(t, {
      "index.js": 'import "./missing.js";\n',
    });

    // Serving would never exit, so the timeout is what catches that
    const { status, stdout, stderr } = spawnSync(process.execPath, serveArgs, {
      cwd: copy,
      env,
      encoding: "utf8",
      timeout: 30000,
    });

    assert.equal(status, 1);
    assert.match(stderr, /Could not resolve "\.\/missing\.js"/);
    assert.doesNotMatch(stdout, /Serving/);
    assert.deepEqual(await readdir(temp), []);
  }
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  test(
    `the e2e client server leaves .dev alone and cleans up on ${signal}`,
    { skip, timeout: 30000 },
    async (t) => {
      const { copy, temp, env } = await copyClient(t, {
        "index.js": 'import "./index.css";\n',
        "index.css": "body { margin: 0; }\n",
      });
      await mkdir(join(copy, ".dev"));
      await writeFile(join(copy, ".dev/index.html"), "from npm run dev");

      const child = spawn(process.execPath, serveArgs, { cwd: copy, env });
      t.after(() => child.kill("SIGKILL"));
      const exited = once(child, "exit");
      let output = "";
      child.stderr.on("data", (chunk) => (output += chunk));
      const url = await new Promise((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
          output += chunk;
          const match = output.match(/http:\/\/localhost:\d+/);
          if (match) resolve(match[0]);
        });
        child.on("exit", () => reject(new Error(output)));
      });

      // A client-side route, so this covers the fallback page
      const page = await (await fetch(`${url}/some/route`)).text();
      const [, script] = page.match(/src="(\/static\/[^"]+\.js)"/);
      assert.equal((await fetch(`${url}${script}`)).status, 200);
      assert.doesNotMatch(page, /EventSource/);
      assert.equal((await readdir(temp)).length, 1);

      child.kill(signal);
      assert.deepEqual(await exited, [0, null]);
      assert.deepEqual(await readdir(temp), []);
      assert.deepEqual(await readdir(join(copy, ".dev")), ["index.html"]);
      assert.equal(
        await readFile(join(copy, ".dev/index.html"), "utf8"),
        "from npm run dev"
      );
    }
  );
}
