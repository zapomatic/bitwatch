import assert from "node:assert/strict";
import { test } from "node:test";
import copyWithFallback from "../../client/src/utils/copyToClipboard.js";

// Replaces a global for one test, then restores the original descriptor
const withGlobal = async (name, value, fn) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  try {
    return await fn();
  } finally {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  }
};

const fakeTextarea = () => ({ tagName: "TEXTAREA", style: {}, selected: false, select() { this.selected = true; } });

// A document whose execCommand reports what the textarea looked like when it ran
const fakeDocument = (execCommand) => {
  const previousFocus = {
    focusCount: 0,
    focus() {
      this.focusCount += 1;
    },
  };
  const calls = { attached: [], execCommand: [] };
  const body = {
    children: [],
    appendChild(node) {
      this.children.push(node);
      return node;
    },
    removeChild(node) {
      this.children = this.children.filter((child) => child !== node);
      return node;
    },
  };
  const doc = {
    activeElement: previousFocus,
    body,
    createElement: (tag) => {
      assert.equal(tag, "textarea");
      return fakeTextarea();
    },
    execCommand: (command) => {
      calls.execCommand.push(command);
      calls.attached = body.children.slice();
      return execCommand(command);
    },
  };
  return { doc, previousFocus, body, calls };
};

const withNavigatorAndDocument = (navigator, doc, fn) =>
  withGlobal("navigator", navigator, () =>
    doc ? withGlobal("document", doc, fn) : fn()
  );

test("Clipboard API success copies without touching document", async () => {
  const written = [];
  const navigator = { clipboard: { writeText: async (text) => written.push(text) } };
  const result = await withNavigatorAndDocument(navigator, undefined, () =>
    copyWithFallback("bc1qexample")
  );
  assert.equal(result, true);
  assert.deepEqual(written, ["bc1qexample"]);
});

test("missing Clipboard API falls back to a temporary textarea", async () => {
  const { doc, previousFocus, body, calls } = fakeDocument(() => true);
  const result = await withNavigatorAndDocument({}, doc, () =>
    copyWithFallback("bc1qexample")
  );
  assert.equal(result, true);
  assert.deepEqual(calls.execCommand, ["copy"]);
  assert.equal(calls.attached.length, 1);
  assert.equal(calls.attached[0].value, "bc1qexample");
  assert.equal(calls.attached[0].selected, true);
  assert.equal(body.children.length, 0);
  assert.equal(previousFocus.focusCount, 1);
});

test("rejected Clipboard API write falls back to execCommand", async () => {
  const { doc, previousFocus, body, calls } = fakeDocument(() => true);
  const navigator = { clipboard: { writeText: async () => Promise.reject(new Error("denied")) } };
  const result = await withNavigatorAndDocument(navigator, doc, () =>
    copyWithFallback("bc1qexample")
  );
  assert.equal(result, true);
  assert.deepEqual(calls.execCommand, ["copy"]);
  assert.equal(body.children.length, 0);
  assert.equal(previousFocus.focusCount, 1);
});

test("execCommand returning false removes the textarea and restores focus", async () => {
  const { doc, previousFocus, body } = fakeDocument(() => false);
  const result = await withNavigatorAndDocument({}, doc, () =>
    copyWithFallback("bc1qexample")
  );
  assert.equal(result, false);
  assert.equal(body.children.length, 0);
  assert.equal(previousFocus.focusCount, 1);
});

test("execCommand throwing returns false, removes the textarea and restores focus", async () => {
  const { doc, previousFocus, body } = fakeDocument(() => {
    throw new Error("copy unsupported");
  });
  const result = await withNavigatorAndDocument({}, doc, () =>
    copyWithFallback("bc1qexample")
  );
  assert.equal(result, false);
  assert.equal(body.children.length, 0);
  assert.equal(previousFocus.focusCount, 1);
});
