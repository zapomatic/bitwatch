import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSatoshis } from "../../client/src/utils/format.js";

// Locale-aware separators: the decimal point and sign character differ by machine
const decimal = (1.5).toLocaleString(undefined, { minimumFractionDigits: 1 }).charAt(1);
const minus = (-1).toLocaleString().charAt(0);
const btc = (text) => text.replace(".", decimal);

test("BTC display shows eight decimal places and the bitcoin sign", () => {
  assert.equal(formatSatoshis(0), `0${decimal}00000000 ₿`);
  assert.equal(formatSatoshis(150000000), btc("1.50000000 ₿"));
  assert.equal(formatSatoshis(50000), btc("0.00050000 ₿"));
  assert.equal(formatSatoshis(1), btc("0.00000001 ₿"));
  assert.equal(formatSatoshis(-50000000), `${minus}0${decimal}50000000 ₿`);
});

test("satoshi display shows whole units with the sat suffix", () => {
  assert.equal(formatSatoshis(0, false), "0 sat");
  assert.equal(formatSatoshis(42, false), "42 sat");
  assert.equal(formatSatoshis(-7, false), `${(-7).toLocaleString()} sat`);
});

test("missing or non-numeric amounts show a dash in both units", () => {
  for (const value of [null, undefined, NaN]) {
    assert.equal(formatSatoshis(value), "—");
    assert.equal(formatSatoshis(value, true), "—");
    assert.equal(formatSatoshis(value, false), "—");
  }
});

test("BTC is the default unit", () => {
  assert.equal(formatSatoshis(42), formatSatoshis(42, true));
  assert.notEqual(formatSatoshis(42), formatSatoshis(42, false));
});
