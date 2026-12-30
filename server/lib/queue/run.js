import queue, { activeItems } from "./index.js";
import enqueue from "./enqueue.js";
import memory from "../memory.js";
import logger, { shortAddress } from "../logger.js";
import emitState from "../emitState.js";
import getAddressBalance from "../getAddressBalance.js";
import getAddressObj from "../getAddressObj.js";
import listAddresses from "../listAddresses.js";
import handleBalanceUpdate from "../handleBalanceUpdate.js";
import savedKeyError from "../savedKeyError.js";
import { PRIVATE_KEY_ERROR } from "../extendedKeyUtils.js";
const testMode = process.env.NODE_ENV === "test";
const emitQueueState = () =>
  emitState({
    collections: memory.db.collections,
    queueLength: queue.items.length,
    apiState: memory.state.apiState,
  });
// Set while there is nothing to poll, so that it is only announced once
let isIdle = false;
const runQueue = async () => {
  const delay = memory.db.apiDelay * (testMode ? 0.5 : 1);
  // With nothing to poll, a stale error would never be cleared from the footer light
  const hasAddresses = listAddresses().length > 0;
  if (!hasAddresses) {
    memory.state.apiState = "UNKNOWN";
  }
  if (!hasAddresses && queue.items.length === 0) {
    if (!isIdle) {
      isIdle = true;
      emitQueueState();
    }
    // No need to look again as often as the API may be called. Test mode
    // polls at the test delay so that a new address is not held up.
    setTimeout(() => {
      runQueue();
    }, testMode ? delay : Math.max(delay, 1000));
    return;
  }
  isIdle = false;
  if (queue.items.length === 0 && !testMode) {
    for (const collectionName of Object.keys(memory.db.collections)) {
      logger.debug(`Enqueuing collection ${collectionName}`);
      // One update for all collections follows below
      enqueue({ collectionName }, { emit: false });
    }
    emitQueueState();
  }

  !testMode &&
    logger.processing(
      `Processing api queue with ${queue.items.length} addresses (${memory.db.apiParallelLimit} concurrent, ${delay}ms delay)`
    );

  // Create tasks for parallel processing, taking items off queue as we go
  const tasks = [];
  const limit = Math.min(queue.items.length, memory.db.apiParallelLimit);

  for (let i = 0; i < limit; i++) {
    const addrObj = queue.items.shift();
    const target = getAddressObj(addrObj);
    const original = target?.address;
    if (!original) continue;

    // A balance would always be zero, so show why instead of asking for one. The
    // addresses of a saved private key are real, so those are still checked.
    const keyError = savedKeyError(target.parentItem);
    if (keyError && keyError !== PRIVATE_KEY_ERROR) {
      tasks.push(async () => {
        original.queued = false;
        original.error = true;
        original.errorMessage = keyError;
        original.actual = null;
      });
      continue;
    }

    activeItems.add(addrObj);
    const checkAddress = async () => {
      // Ensure minimum delay between API calls
      const timeSinceLastProcess = Date.now() - queue.lastProcessedTime;
      if (timeSinceLastProcess < memory.db.apiDelay) {
        await new Promise((resolve) =>
          setTimeout(resolve, memory.db.apiDelay - timeSinceLastProcess)
        );
      }

      if (getAddressObj(addrObj)?.address !== original) return;

      const balance = await getAddressBalance(
        addrObj.address,
        () => {
          memory.state.apiState = "BACKOFF";
          emitQueueState();
        },
        addrObj.testResponse
      );
      queue.lastProcessedTime = Date.now();

      // An edit or import can replace the record even at the same path.
      const found = getAddressObj(addrObj);
      const isCurrent = found?.address === original;
      if (isCurrent) original.queued = false;

      if (balance.error) {
        logger.error(
          `Failed to fetch balance for ${shortAddress(addrObj.address)}`
        );
        if (isCurrent) {
          original.error = true;
          original.errorMessage = balance.message;
          original.actual = null;
        }
        if (
          balance.message?.includes("429") ||
          balance.message?.includes("Too Many Requests")
        ) {
          memory.state.apiState = "BACKOFF";
        } else {
          memory.state.apiState = "ERROR";
        }
      } else {
        if (isCurrent) {
          await handleBalanceUpdate({
            address: addrObj.address,
            balance,
            collectionName: found.collectionName,
            extendedKeyName: found.extendedKeyName,
            descriptorName: found.descriptorName,
          });
        } else {
          logger.debug(
            `runQueue: Address ${shortAddress(addrObj.address)} was removed or replaced during the balance check`
          );
        }
        memory.state.apiState = "GOOD";
      }
    };
    // One failing address must not stop the batch or the next pass
    tasks.push(() =>
      checkAddress()
        .catch((error) => {
          logger.error(
            `Failed to check ${shortAddress(addrObj.address)}: ${error.message}`
          );
          if (getAddressObj(addrObj)?.address === original) {
            original.queued = false;
          }
        })
        .finally(() => activeItems.delete(addrObj))
    );
  }

  // tasks is already capped at apiParallelLimit
  await Promise.all(tasks.map((task) => task()));

  // One update for the whole batch: each one carries the entire database.
  // Skipped addresses still shorten the queue, so they count too.
  if (limit > 0) {
    emitQueueState();
  }

  setTimeout(() => {
    runQueue();
  }, delay);
};

export default runQueue;
