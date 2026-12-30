import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getStoredExpandedState,
  pruneStoredExpandedState,
  removeStoredExpandedState,
  setStoredExpandedState,
} from "../../client/src/utils/expandedState.js";
import {
  getStoredDisplayUnit,
  setStoredDisplayUnit,
} from "../../client/src/utils/storage.js";

const EXPANDED_KEY = "bitwatch_expanded_collections";
const UNIT_KEY = "bitwatch_display_unit";

const withWindow = async (window, fn) => {
  const originalWindow = globalThis.window;
  globalThis.window = window;

  try {
    await fn();
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }
};

const memoryStorage = (values) => ({
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
});

const withLocalStorage = (initialValue, fn) => {
  const values = new Map([[EXPANDED_KEY, initialValue]]);
  return withWindow({ localStorage: memoryStorage(values) }, () => fn(values));
};

const fail = (name) => () => {
  throw new globalThis.DOMException("storage unavailable", name);
};

const useEveryHelper = () => {
  assert.equal(getStoredExpandedState("Donations"), undefined);
  setStoredExpandedState("Donations", true);
  removeStoredExpandedState("Donations");
  pruneStoredExpandedState(["Donations"]);
  assert.equal(getStoredDisplayUnit(), true);
  setStoredDisplayUnit(false);
};

test("pruneStoredExpandedState removes stale names and preserves active state", () =>
  withLocalStorage(
    JSON.stringify({ Retained: true, Removed: false }),
    (values) => {
      pruneStoredExpandedState(["Retained", "New"]);
      assert.deepEqual(JSON.parse(values.get(EXPANDED_KEY)), {
        Retained: true,
      });
    }
  ));

for (const [label, value] of [
  ["every stored name is active", JSON.stringify({ Retained: true })],
  ["nothing is stored", undefined],
]) {
  test(`pruneStoredExpandedState does not write when ${label}`, () =>
    withLocalStorage(value, () => {
      let writes = 0;
      globalThis.window.localStorage.setItem = () => (writes += 1);
      pruneStoredExpandedState(["Retained", "New"]);
      assert.equal(writes, 0);
    }));
}

for (const corrupted of ["{oops", "null", "[]", "[true]", "5", '"text"']) {
  test(`pruneStoredExpandedState replaces corrupted state ${corrupted}`, () =>
    withLocalStorage(corrupted, (values) => {
      pruneStoredExpandedState(["Donations"]);
      assert.equal(values.get(EXPANDED_KEY), "{}");
    }));

  test(`corrupted expanded state ${corrupted} reads as empty and is replaced`, () =>
    withLocalStorage(corrupted, (values) => {
      assert.equal(getStoredExpandedState("0"), undefined);
      removeStoredExpandedState("Donations");
      pruneStoredExpandedState(["Donations"]);
      setStoredExpandedState("Donations", false);
      assert.deepEqual(JSON.parse(values.get(EXPANDED_KEY)), {
        Donations: false,
      });
    }));
}

test("only a saved boolean counts as a collection's expanded state", () =>
  withLocalStorage(JSON.stringify({ Donations: "yes" }), () => {
    for (const name of ["Donations", "constructor", "toString", "__proto__"]) {
      assert.equal(getStoredExpandedState(name), undefined);
    }
    setStoredExpandedState("constructor", false);
    assert.equal(getStoredExpandedState("constructor"), false);
  }));

for (const errorName of ["SecurityError", "QuotaExceededError"]) {
  test(`helpers do not throw when getItem and setItem raise ${errorName}`, () =>
    withWindow(
      { localStorage: { getItem: fail(errorName), setItem: fail(errorName) } },
      useEveryHelper
    ));
}

test("helpers do not throw when reading window.localStorage itself throws", () =>
  withWindow(
    Object.defineProperty({}, "localStorage", { get: fail("SecurityError") }),
    useEveryHelper
  ));

test("the display unit is saved and read back", () =>
  withLocalStorage(undefined, (values) => {
    assert.equal(getStoredDisplayUnit(), true);
    setStoredDisplayUnit(false);
    assert.equal(values.get(UNIT_KEY), "false");
    assert.equal(getStoredDisplayUnit(), false);
  }));

test("a corrupted or non-boolean display unit reads as BTC", () =>
  withLocalStorage(undefined, (values) => {
    for (const corrupted of ["{oops", "null", "[]", "0", '"false"', "{}"]) {
      values.set(UNIT_KEY, corrupted);
      assert.equal(getStoredDisplayUnit(), true, corrupted);
    }
  }));
