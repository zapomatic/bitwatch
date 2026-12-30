import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countFields,
  parseCounts,
} from "../../client/src/Addresses/countFields.js";

const defaults = { gapLimit: "2", initialAddresses: "5", skip: "0" };

test("count fields start from the entry, else the defaults", () => {
  assert.deepEqual(countFields(), defaults);
  assert.deepEqual(countFields({ gapLimit: null }), defaults);
  assert.deepEqual(
    countFields({ gapLimit: 0, initialAddresses: 9, skip: 4 }),
    { gapLimit: "0", initialAddresses: "9", skip: "4" }
  );
});

test("typed counts are sent as numbers", () => {
  assert.deepEqual(
    parseCounts({ gapLimit: "0", initialAddresses: "1", skip: "12" }),
    { counts: { gapLimit: 0, initialAddresses: 1, skip: 12 } }
  );
});

test("a blank or out of range count is named in the error", () => {
  for (const [field, label, min, bad] of [
    ["gapLimit", "Gap Limit", 0, ["", " ", "-1", "1.5"]],
    ["initialAddresses", "Initial Addresses", 1, ["", "0"]],
    ["skip", "Skip", 0, ["", "-1", "9007199254740992"]],
  ]) {
    for (const value of bad) {
      assert.deepEqual(parseCounts({ ...defaults, [field]: value }), {
        error: `${label} must be a whole number of ${min} or more`,
      });
    }
  }
});
