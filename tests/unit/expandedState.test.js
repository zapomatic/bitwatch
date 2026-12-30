import assert from "node:assert/strict";
import { test } from "node:test";
import { pruneStoredExpandedState } from "../../client/src/utils/expandedState.js";

const withLocalStorage = async (initialValue, fn) => {
  const originalWindow = globalThis.window;
  const values = new Map([["bitwatch_expanded_collections", initialValue]]);
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };

  try {
    await fn(values);
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }
};

test("pruneStoredExpandedState removes stale names and preserves active state", () =>
  withLocalStorage(
    JSON.stringify({ Retained: true, Removed: false }),
    (values) => {
      pruneStoredExpandedState(["Retained", "New"]);
      assert.deepEqual(
        JSON.parse(values.get("bitwatch_expanded_collections")),
        { Retained: true }
      );
    }
  ));
