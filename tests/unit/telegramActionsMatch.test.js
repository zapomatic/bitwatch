import "./setup-data-dir.js";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import memory from "../../server/lib/memory.js";
import { getAddressMessage } from "../../server/lib/telegramActions.js";

const entry = (name, address) => ({ name, address });
const originalDb = memory.db;

beforeEach(() => {
  memory.db = {
    ...originalDb,
    collections: {
      Main: {
        addresses: [
          entry("cold", "addr-cold"),
          entry("cold 2", "addr-cold-2"),
          entry("shared", "addr-main-shared"),
        ],
        extendedKeys: [
          {
            name: "wallet",
            addresses: Array.from({ length: 11 }, (_, i) =>
              entry(`wallet ${i + 1}`, `addr-wallet-${i + 1}`)
            ),
          },
        ],
      },
      Other: { addresses: [entry("shared", "addr-other-shared")] },
    },
  };
});

afterEach(() => {
  memory.db = originalDb;
});

const assertSelects = (query, address) => {
  const { message, error } = getAddressMessage(query);
  assert.equal(error, undefined);
  assert.ok(message.includes(`/address/${address}"`), message);
};

test("an exact name or path wins over longer names that contain it", () => {
  assertSelects("cold", "addr-cold");
  assertSelects("MAIN/COLD", "addr-cold");
  assertSelects("Main/wallet/wallet 1", "addr-wallet-1");
});

test("an exact address selects it", () => {
  assertSelects("addr-wallet-1", "addr-wallet-1");
});

test("a name used twice lists both paths, and each path selects one", () => {
  const { error } = getAddressMessage("shared");
  assert.match(error, /Multiple addresses/);
  assert.match(error, /- Main\/shared\n- Other\/shared/);
  assertSelects("Main/shared", "addr-main-shared");
  assertSelects("Other/shared", "addr-other-shared");
});

test("partial text that matches one address still works", () => {
  assertSelects("old 2", "addr-cold-2");
});
