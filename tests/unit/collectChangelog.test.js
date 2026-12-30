import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import collectChangelog from "../../scripts/collect-changelog.js";

const setup = (t, changelog, entries) => {
  const root = mkdtempSync(path.join(tmpdir(), "bitwatch-changelog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "changelog.d"));
  writeFileSync(path.join(root, "CHANGELOG.md"), changelog);
  for (const [name, text] of Object.entries(entries)) {
    writeFileSync(path.join(root, "changelog.d", name), text);
  }
  return {
    root,
    changelog: () => readFileSync(path.join(root, "CHANGELOG.md"), "utf8"),
    entries: () => readdirSync(path.join(root, "changelog.d")).sort(),
  };
};

test("moves entries above the existing unreleased ones and deletes their files", (t) => {
  const project = setup(
    t,
    "# Changelog\n\n## Unreleased\n\n- Existing entry.\n\n## 1.8.0\n\n- Old entry.\n",
    {
      "README.md": "How to add an entry.\n",
      "9.md": "- Nine.\n",
      "10.md": "\n- Ten, first.\n- Ten, second.\n\n",
    }
  );

  assert.deepEqual(collectChangelog(project.root), ["9.md", "10.md"]);
  assert.equal(
    project.changelog(),
    "# Changelog\n\n## Unreleased\n\n- Nine.\n- Ten, first.\n- Ten, second.\n- Existing entry.\n\n## 1.8.0\n\n- Old entry.\n"
  );
  assert.deepEqual(project.entries(), ["README.md"]);
});

test("adds an Unreleased section when the last release removed it", (t) => {
  const project = setup(t, "# Changelog\n\n## 1.9.0\n\n- Old entry.\n", {
    "12.md": "- New with $& and $1 in it.",
  });

  collectChangelog(project.root);
  assert.equal(
    project.changelog(),
    "# Changelog\n\n## Unreleased\n\n- New with $& and $1 in it.\n\n## 1.9.0\n\n- Old entry.\n"
  );
});

test("changes nothing when there are no entries", (t) => {
  const before = "# Changelog\n\n## 1.9.0\n\n- Old entry.\n";
  const project = setup(t, before, { "README.md": "How to add an entry.\n" });

  assert.deepEqual(collectChangelog(project.root), []);
  assert.equal(project.changelog(), before);
});

test("rejects an entry that is not a bullet list and keeps every file", (t) => {
  const before = "# Changelog\n\n## Unreleased\n\n- Existing entry.\n";
  const project = setup(t, before, { "1.md": "- Fine.\n", "2.md": "\n" });

  assert.throws(() => collectChangelog(project.root), /changelog\.d\/2\.md/);
  assert.equal(project.changelog(), before);
  assert.deepEqual(project.entries(), ["1.md", "2.md"]);
});

test("keeps entries when the changelog has no releases or trailing newline", (t) => {
  for (const before of ["# Changelog\n\n## Unreleased", "# Changelog"]) {
    const project = setup(t, before, { "3.md": "- Three.\n" });

    collectChangelog(project.root);
    assert.equal(project.changelog(), "# Changelog\n\n## Unreleased\n\n- Three.\n");
  }
});
