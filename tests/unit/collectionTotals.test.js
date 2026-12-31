import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateCollectionTotals,
  hasUnacceptedChange,
  reuseUnchangedCollections,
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

// A new copy each time, as parsing a server push gives
const watchList = () =>
  JSON.parse(
    JSON.stringify({
      Savings: {
        addresses: [
          address({ chain_in: 5 }, { address: "a", monitor: { chain_in: "alert" } }),
          address({}, { address: "b", queued: true }),
        ],
        extendedKeys: [{ name: "key", addresses: [address({ chain_in: 2 })] }],
        descriptors: [{ name: "desc", addresses: [address({ chain_in: 3 })] }],
      },
      Spending: { addresses: [address({}, { error: true, errorMessage: "x" })] },
    })
  );

test("an identical push returns the previous watch list", () => {
  const prev = watchList();
  assert.equal(reuseUnchangedCollections(prev, watchList()), prev);
});

test("one changed address leaves everything else as it was", () => {
  const prev = watchList();
  const next = watchList();
  next.Savings.addresses[0].actual.chain_in = 9;
  const result = reuseUnchangedCollections(prev, next);

  assert.deepEqual(result, next);
  assert.notEqual(result, prev);
  assert.notEqual(result.Savings, prev.Savings);
  assert.equal(result.Spending, prev.Spending);
  const [changed, other] = result.Savings.addresses;
  const [before, otherBefore] = prev.Savings.addresses;
  assert.notEqual(changed, before);
  assert.notEqual(changed.actual, before.actual);
  assert.equal(changed.expect, before.expect);
  assert.equal(changed.monitor, before.monitor);
  assert.equal(other, otherBefore);
  assert.equal(result.Savings.extendedKeys, prev.Savings.extendedKeys);
  assert.equal(result.Savings.descriptors, prev.Savings.descriptors);
});

test("a field that disappeared counts as a change", () => {
  const prev = watchList();
  const next = watchList();
  delete next.Savings.addresses[1].queued;
  delete next.Spending.addresses[0].error;
  const result = reuseUnchangedCollections(prev, next);
  assert.equal("queued" in result.Savings.addresses[1], false);
  assert.equal("error" in result.Spending.addresses[0], false);
  assert.equal(result.Savings.addresses[0], prev.Savings.addresses[0]);
});

test("new key and array orders are kept", () => {
  const prev = watchList();
  const next = watchList();
  next.Savings.addresses.reverse();
  const reordered = { Spending: next.Spending, Savings: next.Savings };
  const result = reuseUnchangedCollections(prev, reordered);
  assert.deepEqual(Object.keys(result), ["Spending", "Savings"]);
  assert.deepEqual(
    result.Savings.addresses.map((a) => a.address),
    ["b", "a"]
  );
  assert.equal(result.Spending, prev.Spending);

  const swapped = { Spending: prev.Spending, Savings: prev.Savings };
  assert.notEqual(reuseUnchangedCollections(prev, swapped), prev);
});

test("a removed collection disappears", () => {
  const prev = watchList();
  const next = watchList();
  delete next.Spending;
  const result = reuseUnchangedCollections(prev, next);
  assert.deepEqual(Object.keys(result), ["Savings"]);
  assert.equal(result.Savings, prev.Savings);
});

test("collection names that match object internals are compared as data", () => {
  const next = JSON.parse(
    '{"__proto__":{"addresses":[]},"constructor":{"addresses":[]}}'
  );
  const result = reuseUnchangedCollections({}, next);
  assert.deepEqual(Object.keys(result), ["__proto__", "constructor"]);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
});

test("totals add up single and derived addresses", () => {
  assert.deepEqual(calculateCollectionTotals(watchList().Savings), {
    chain_in: 10,
    chain_out: 0,
    mempool_in: 0,
    mempool_out: 0,
    expect_chain_in: 0,
    expect_chain_out: 0,
    expect_mempool_in: 0,
    expect_mempool_out: 0,
    hasError: false,
    hasPending: false,
    chainChanged: true,
    mempoolChanged: false,
    addressCount: 4,
    errorMessage: null,
  });
});
