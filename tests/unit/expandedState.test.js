import assert from "node:assert/strict";
import { test } from "node:test";
import {
  pruneStoredExpandedState,
  setStoredExpandedState,
} from "../../client/src/utils/expandedState.js";

test("import keeps expansion only for collections still present", (t) => {
  const storage = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  };
  t.after(() => delete globalThis.window);

  const key = "bitwatch_expanded_collections";
  setStoredExpandedState("Removed", true);
  setStoredExpandedState("Closed", false);
  setStoredExpandedState("Open", true);
  const replacement = { Open: {}, Closed: {}, New: {} };
  pruneStoredExpandedState(Object.keys(replacement));
  assert.deepEqual(JSON.parse(storage.get(key)), { Open: true, Closed: false });

  pruneStoredExpandedState([]);
  assert.deepEqual(JSON.parse(storage.get(key)), {});
});
