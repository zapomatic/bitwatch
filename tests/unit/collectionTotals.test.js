import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateCollectionTotals,
  hasUnacceptedChange,
} from "../../client/src/utils/collection.js";

const zero = { chain_in: 0, chain_out: 0, mempool_in: 0, mempool_out: 0 };
const address = (actual, extra) => ({
  actual: { ...zero, ...actual },
  expect: { ...zero },
  ...extra,
});

test("equal received and sent amounts still count as a change", () => {
  for (const scope of ["chain", "mempool"]) {
    const emptied = address({
      [`${scope}_in`]: 700000,
      [`${scope}_out`]: 700000,
    });
    const other = scope === "chain" ? "mempool" : "chain";
    for (const group of [
      { addresses: [emptied] },
      { extendedKeys: [{ addresses: [emptied] }] },
      { descriptors: [{ addresses: [emptied] }] },
    ]) {
      const totals = calculateCollectionTotals(group);
      assert.equal(totals[`${scope}Changed`], true);
      assert.equal(totals[`${other}Changed`], false);
      assert.equal(totals[`${scope}_in`] - totals[`${scope}_out`], 0);
    }
  }
});

test("offsetting changes across addresses still count", () => {
  const totals = calculateCollectionTotals({
    addresses: [address({ chain_in: 5 }), address({ chain_out: 5 })],
  });
  assert.equal(totals.chainChanged, true);
});

test("accepted and not yet checked addresses are unchanged", () => {
  const accepted = address({ chain_in: 5, chain_out: 5 });
  accepted.expect = { ...accepted.actual };
  const totals = calculateCollectionTotals({
    addresses: [accepted, { expect: { ...zero } }],
  });
  assert.equal(totals.chainChanged, false);
  assert.equal(totals.mempoolChanged, false);
});

test("an errored address with an unaccepted balance is still flagged", () => {
  const errored = address({ chain_in: 5 }, { error: true });
  assert.equal(hasUnacceptedChange(errored, "chain"), true);
  assert.equal(
    calculateCollectionTotals({ addresses: [errored] }).chainChanged,
    true
  );
});

test("the address count includes extended key and descriptor addresses", () => {
  const pending = { expect: { ...zero } };
  const { addressCount } = calculateCollectionTotals({
    addresses: [address({ chain_in: 5 })],
    extendedKeys: [{ addresses: [pending, address({}, { error: true })] }],
    descriptors: [{ addresses: [address()] }],
  });
  assert.equal(addressCount, 4);
  assert.equal(calculateCollectionTotals({}).addressCount, 0);
});

test("errorMessage is the first errored single address's message", () => {
  const totals = calculateCollectionTotals({
    addresses: [
      address({ chain_in: 5 }),
      { ...address(), error: true, errorMessage: "Rate limited" },
    ],
  });
  assert.equal(totals.hasError, true);
  assert.equal(totals.errorMessage, "Rate limited");
});

test("errorMessage comes from an errored derived address", () => {
  const totals = calculateCollectionTotals({
    addresses: [address({ chain_in: 5 })],
    extendedKeys: [
      {
        addresses: [
          address({ chain_in: 1 }),
          { ...address(), error: true, errorMessage: "Fulcrum timed out" },
        ],
      },
    ],
  });
  assert.equal(totals.hasError, true);
  assert.equal(totals.errorMessage, "Fulcrum timed out");
});

test("errorMessage is null when no address errored", () => {
  const totals = calculateCollectionTotals({
    addresses: [address({ chain_in: 5 })],
    descriptors: [{ addresses: [address({ chain_in: 1 })] }],
  });
  assert.equal(totals.hasError, false);
  assert.equal(totals.errorMessage, null);
});
