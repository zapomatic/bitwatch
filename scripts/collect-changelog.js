// Moves the entries in changelog.d/ into the Unreleased section of CHANGELOG.md

import { readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const collectChangelog = (root) => {
  const dir = path.join(root, "changelog.d");
  const file = path.join(root, "CHANGELOG.md");
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!names.length) return names;

  const entries = names.map((name) => {
    const text = readFileSync(path.join(dir, name), "utf8").trim();
    if (!text.startsWith("- ")) {
      throw new Error(`changelog.d/${name} must be a list of "- " entries`);
    }
    return text;
  });

  const changelog = readFileSync(file, "utf8");
  const heading = "## Unreleased";
  let start = changelog.search(/^## Unreleased$/m);
  let end = start + heading.length;
  if (start < 0) {
    // No unreleased section yet, so add one above the latest release
    start = changelog.search(/^## /m);
    if (start < 0) start = changelog.length;
    end = start;
  }
  const before = changelog.slice(0, start).trim();
  const after = changelog.slice(end).trim();
  const separator = after.startsWith("- ") ? "\n" : "\n\n";
  const added = entries.join("\n");
  writeFileSync(
    file,
    `${before}\n\n${heading}\n\n${after ? added + separator + after : added}\n`
  );
  for (const name of names) rmSync(path.join(dir, name));
  return names;
};

export default collectChangelog;

if (realpathSync(process.argv[1]) === import.meta.filename) {
  const names = collectChangelog(path.join(import.meta.dirname, ".."));
  console.log(`Moved ${names.length} changelog file(s) into CHANGELOG.md`);
}
