import memory from "./memory.js";
import logger, { shortAddress } from "./logger.js";
import detectBalanceChanges from "./detectBalanceChanges.js";
import getGapNeeded from "./getGapNeeded.js";
import { deriveExtendedKeyAddresses } from "./deriveExtendedKeyAddresses.js";
import { deriveAddresses } from "./descriptors.js";
import telegram from "./telegram.js";
import getAddressObj from "./getAddressObj.js";
import resolveNotifyChatId from "./resolveNotifyChatId.js";
import savedKeyError from "./savedKeyError.js";
import enqueue from "./queue/enqueue.js";

// Records with an alert in flight, so a check that lands during a send does not
// send it again. Anything new it saw is picked up by the next check.
const sending = new WeakSet();

// Set when a save after a balance update failed. Until a save succeeds, every
// check saves, so a change that never reached disk is not lost at restart.
let saveFailed = false;

// The persisted part of an address (see serializeAddress in memory.js) that
// this check can change. Taken as a string, because expect and alerted are
// mutated in place.
const persistedState = (addr) => JSON.stringify([addr.expect, addr.alerted]);

export default async ({
  address,
  balance,
  collectionName,
  extendedKeyName,
  descriptorName,
}) => {
  logger.debug(
    `handleBalanceUpdate: Handling balance update for ${address} in ${collectionName}/${
      extendedKeyName || descriptorName || "root"
    }`
  );

  // Find address using getAddressObj helper
  const location = {
    address,
    collectionName,
    extendedKeyName,
    descriptorName,
  };
  const found = getAddressObj(location);

  if (!found) {
    logger.error(
      `handleBalanceUpdate: Address ${shortAddress(address)} not found`
    );
    return { error: "Address not found" };
  }

  let { address: addr, parentItem } = found;

  logger.debug(
    `Found address ${address} in ${
      descriptorName
        ? "descriptor"
        : extendedKeyName
        ? "extended key"
        : "main addresses"
    }`
  );

  // Store old balance for comparison
  const oldBalance = addr.actual || {
    chain_in: 0,
    chain_out: 0,
    mempool_in: 0,
    mempool_out: 0,
  };

  // Ensure balance.actual exists and has all required fields
  const newBalance = {
    chain_in: balance.actual?.chain_in ?? 0,
    chain_out: balance.actual?.chain_out ?? 0,
    mempool_in: balance.actual?.mempool_in ?? 0,
    mempool_out: balance.actual?.mempool_out ?? 0,
    tx_count: balance.actual?.tx_count ?? 0,
  };

  logger.debug(
    `Updating balance from ${JSON.stringify(oldBalance)} to ${JSON.stringify(
      newBalance
    )}`
  );

  const persistedBefore = persistedState(addr);
  let persistedChanged = false;

  // Update the address with new balance, preserving expect object
  addr.actual = newBalance;
  // A saved private key keeps its alerts, but shows why it must be replaced
  const keyError = savedKeyError(parentItem);
  addr.error = balance.error || Boolean(keyError);
  addr.errorMessage = balance.errorMessage || keyError;
  addr.expect = addr.expect || {
    chain_in: 0,
    chain_out: 0,
    mempool_in: 0,
    mempool_out: 0,
  };

  // Check for balance changes and handle notifications
  const changes = detectBalanceChanges(addr, collectionName);
  if (changes && !sending.has(addr)) {
    // Resolve which Telegram chat should receive this alert (per-address >
    // per-key/descriptor > per-collection > global default) and notify.
    const chatId = resolveNotifyChatId({
      addr,
      parentItem,
      collectionName,
    });
    let delivered;
    sending.add(addr);
    try {
      delivered = await telegram.notifyBalanceChange(
        address,
        changes,
        collectionName,
        addr.name,
        chatId,
        parentItem?.name
      );
    } finally {
      sending.delete(addr);
    }

    // An accept, edit, delete or import can land during the send, so carry on
    // with the records now in the database. A removal has already been saved.
    const current = getAddressObj(location);
    if (!current) return { success: true };
    ({ address: addr, parentItem } = current);

    // Only delivered values are remembered, so a failed send is retried. A
    // balance accepted during the send has nothing left outstanding.
    if (delivered) {
      for (const [type, value] of Object.entries(changes)) {
        const expected = addr.expect?.[type];
        const accepted =
          expected === value ||
          (addr.actual && expected === addr.actual[type]);
        if (accepted) continue;
        addr.alerted ||= {};
        addr.alerted[type] = value;
        persistedChanged = true;
      }
    }
  }

  // Check if we need to derive more addresses after any balance update
  const indexes = (parentItem?.addresses ?? [])
    .map((record) => record.index)
    .filter(Number.isInteger);
  if (parentItem && !indexes.length) {
    logger.warning(
      `Cannot derive more addresses for ${parentItem.name}: no address has an index`
    );
  } else if (parentItem) {
    const addressesNeeded = getGapNeeded(parentItem);
    logger.debug(
      `Gap check for ${parentItem.name}: addressesNeeded=${addressesNeeded}, totalAddresses=${parentItem.addresses.length}`
    );
    if (addressesNeeded) {
      logger.debug(
        `After balance update, need ${addressesNeeded} more to maintain gap limit`
      );
      // Calculate the next index to derive from
      const nextIndex = Math.max(...indexes) + 1;

      logger.info(
        `Deriving ${addressesNeeded} more addresses starting at index ${nextIndex} for ${parentItem.name}`
      );

      // Derive more addresses. A key saved or imported with a typo throws here,
      // and must not stop the balance update.
      let additionalAddresses = null;
      try {
        additionalAddresses = extendedKeyName
          ? deriveExtendedKeyAddresses({
              key: parentItem.key,
              skip: 0,
              startIndex: nextIndex,
              count: addressesNeeded,
              derivationPath: parentItem.derivationPath,
            })
          : deriveAddresses(parentItem.descriptor, nextIndex, addressesNeeded, 0);
      } catch (error) {
        logger.error(
          `Failed to derive more addresses for ${parentItem.name}: ${error.message}`
        );
      }

      if (
        extendedKeyName ? additionalAddresses : additionalAddresses?.success
      ) {
        // Add new addresses to parent item
        const additionalAddressRecords = (
          extendedKeyName ? additionalAddresses : additionalAddresses.data
        ).map((addr) => ({
          address: addr.address,
          name: `${parentItem.name} ${addr.index}`,
          index: addr.index,
          expect: {
            chain_in: 0,
            chain_out: 0,
            mempool_in: 0,
            mempool_out: 0,
          },
          monitor: parentItem.monitor || memory.db.monitor,
          actual: null,
          error: false,
          errorMessage: null,
        }));

        // Add new addresses and sort by index to maintain order
        parentItem.addresses = [
          ...parentItem.addresses,
          ...additionalAddressRecords,
        ].sort((a, b) => a.index - b.index);
        persistedChanged = true;
        logger.info(
          `Added ${additionalAddressRecords.length} additional addresses to ${
            descriptorName ? "descriptor" : "extended key"
          }: ${additionalAddressRecords.map((a) => a.index).join(", ")}`
        );
        // Check them in this polling cycle. The queue runner broadcasts the state
        // after its batch, so no update is sent for each one here.
        for (const record of additionalAddressRecords) {
          enqueue(
            {
              collectionName,
              extendedKeyName,
              descriptorName,
              address: record.address,
            },
            { emit: false }
          );
        }
      }
    }
  }

  // Balance polls that change nothing persisted skip the save
  if (
    !persistedChanged &&
    !saveFailed &&
    persistedState(addr) === persistedBefore
  ) {
    return { success: true };
  }

  // saveDb only writes when the persisted data differs from the file
  if (!memory.saveDb()) {
    saveFailed = true;
    logger.error(`Failed to save balance update for ${shortAddress(address)}`);
    return { error: "Failed to save balance update" };
  }
  saveFailed = false;

  return { success: true };
};
