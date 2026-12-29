import logger, { shortAddress } from "./logger.js";

const BALANCE_TYPES = ["chain_in", "chain_out", "mempool_in", "mempool_out"];

// Returns the balances in addr.actual that still need an alert, or null.
// addr.alerted[type] holds the last value that was delivered, or false.
export default (addr, collectionName) => {
  // Initialize alerted field if it doesn't exist
  if (!addr.alerted) {
    addr.alerted = {
      chain_in: false,
      chain_out: false,
      mempool_in: false,
      mempool_out: false,
    };
  }

  // tx_count is stored in actual but is not a balance, so it never alerts.
  const changes = {};
  for (const [type, value] of Object.entries(addr.actual)) {
    if (!BALANCE_TYPES.includes(type)) continue;
    if (value !== addr.expect[type] && addr.monitor?.[type] === "auto-accept") {
      logger.info(
        `auto-accept ${type} for ${shortAddress(addr.address)}`
      );
      logger.debug(
        `auto-accept ${type} (${value}) for ${addr.address} (${collectionName}/${addr.name})`
      );
      addr.expect[type] = value;
    }

    if (value === addr.expect[type]) {
      addr.alerted[type] = false;
    } else if (addr.alerted[type] !== value) {
      changes[type] = value;
    }
  }

  if (Object.keys(changes).length === 0) return null;

  logger.debug(`Balance changes detected for ${addr.address} (${collectionName}/${addr.name}):
Expected: chain_in=${addr.expect.chain_in}, chain_out=${addr.expect.chain_out}, mempool_in=${addr.expect.mempool_in}, mempool_out=${addr.expect.mempool_out}
Actual: chain_in=${addr.actual.chain_in}, chain_out=${addr.actual.chain_out}, mempool_in=${addr.actual.mempool_in}, mempool_out=${addr.actual.mempool_out}`);

  return changes;
};
