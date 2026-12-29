import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
const __dirname = path.dirname(__filename); // get the name of the directory

// Ensure data directory exists
const dataDir = process.env.DATA_DIR || path.join(__dirname, "../data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbFile = path.join(dataDir, "db.json");
const dbTmpFile = `${dbFile}.tmp`;
const sampleDbFile = path.join(
  __dirname,
  process.env.NODE_ENV === "test" ? "../db.test.json" : "../db.sample.json"
);

// Write to a temporary file and rename it over db.json, so a failed write
// (full disk, power cut) leaves the previous db.json intact. Throws on failure.
const writeDbFile = (contents) => {
  try {
    fs.writeFileSync(dbTmpFile, contents, { flush: true });
    fs.renameSync(dbTmpFile, dbFile);
  } catch (err) {
    try {
      fs.rmSync(dbTmpFile, { force: true });
    } catch {
      // Best effort: the temporary file may not be removable
    }
    throw err;
  }
};

// Initialize db.json if it doesn't exist
if (!fs.existsSync(dbFile)) {
  // Read the sample database file
  const sampleDb = JSON.parse(fs.readFileSync(sampleDbFile, "utf8"));

  // Update the API URL if environment variable is set
  if (process.env.MEMPOOL_API) {
    sampleDb.api = process.env.MEMPOOL_API;
  }

  // Write the initialized database
  writeDbFile(JSON.stringify(sampleDb, null, 2));
}

// Returns the value as a number when it is a positive number (or numeric
// string), otherwise undefined.
export const toPositiveNumber = (value) => {
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number > 0
    ? number
    : undefined;
};

const loadDb = () => {
  const data = fs.readFileSync(dbFile, "utf8");
  const db = JSON.parse(data);
  const sampleDb = JSON.parse(fs.readFileSync(sampleDbFile, "utf8"));

  // If monitor settings are missing, get them from sample db
  if (!db.monitor) {
    db.monitor = sampleDb.monitor;
  }

  // Databases from before v1.5.0 have no apiDelay, and a blank limit can be
  // saved; use the sample value for anything that is not a positive number.
  db.apiDelay = toPositiveNumber(db.apiDelay) ?? sampleDb.apiDelay;
  db.apiParallelLimit =
    toPositiveNumber(db.apiParallelLimit) ?? sampleDb.apiParallelLimit;

  if (process.env.DEBUG) {
    db.debugLogging = true;
  }

  return db;
};

// Persist a notification override as just `{ chatId }`, or drop it entirely
// when no chat ID is set (undefined values are omitted by JSON.stringify).
const normalizeNotify = (notify) =>
  notify?.chatId ? { chatId: notify.chatId } : undefined;

const saveDb = () => {
  // Create a clean copy of the database without ephemeral data
  const cleanDb = {
    ...memory.db,
    collections: Object.fromEntries(
      Object.entries(memory.db.collections).map(([name, collection]) => [
        name,
        {
          ...collection,
          notify: normalizeNotify(collection.notify),
          addresses: collection.addresses.map((addr) => ({
            address: addr.address,
            name: addr.name,
            expect: addr.expect,
            alerted: addr.alerted,
            trackWebsocket: addr.trackWebsocket,
            notify: normalizeNotify(addr.notify),
            monitor: addr.monitor
              ? {
                  chain_in: addr.monitor.chain_in,
                  chain_out: addr.monitor.chain_out,
                  mempool_in: addr.monitor.mempool_in,
                  mempool_out: addr.monitor.mempool_out,
                }
              : memory.db.monitor,
          })),
          extendedKeys: collection.extendedKeys?.map((extKey) => ({
            key: extKey.key,
            name: extKey.name,
            derivationPath: extKey.derivationPath,
            gapLimit: extKey.gapLimit,
            skip: extKey.skip,
            initialAddresses: extKey.initialAddresses,
            notify: normalizeNotify(extKey.notify),
            monitor: extKey.monitor
              ? {
                  chain_in: extKey.monitor.chain_in,
                  chain_out: extKey.monitor.chain_out,
                  mempool_in: extKey.monitor.mempool_in,
                  mempool_out: extKey.monitor.mempool_out,
                }
              : memory.db.monitor,
            addresses: extKey.addresses.map((addr) => ({
              address: addr.address,
              name: addr.name,
              index: addr.index,
              expect: addr.expect,
              alerted: addr.alerted,
              trackWebsocket: addr.trackWebsocket,
              notify: normalizeNotify(addr.notify),
              monitor: addr.monitor
                ? {
                    chain_in: addr.monitor.chain_in,
                    chain_out: addr.monitor.chain_out,
                    mempool_in: addr.monitor.mempool_in,
                    mempool_out: addr.monitor.mempool_out,
                  }
                : extKey.monitor
                ? {
                    chain_in: extKey.monitor.chain_in,
                    chain_out: extKey.monitor.chain_out,
                    mempool_in: extKey.monitor.mempool_in,
                    mempool_out: extKey.monitor.mempool_out,
                  }
                : memory.db.monitor,
            })),
          })),
          descriptors: collection.descriptors?.map((desc) => ({
            descriptor: desc.descriptor,
            name: desc.name,
            gapLimit: desc.gapLimit,
            skip: desc.skip,
            initialAddresses: desc.initialAddresses,
            type: desc.type,
            scriptType: desc.scriptType,
            requiredSignatures: desc.requiredSignatures,
            totalSignatures: desc.totalSignatures,
            notify: normalizeNotify(desc.notify),
            monitor: desc.monitor
              ? {
                  chain_in: desc.monitor.chain_in,
                  chain_out: desc.monitor.chain_out,
                  mempool_in: desc.monitor.mempool_in,
                  mempool_out: desc.monitor.mempool_out,
                }
              : memory.db.monitor,
            addresses: desc.addresses.map((addr) => ({
              address: addr.address,
              name: addr.name,
              index: addr.index,
              expect: addr.expect,
              alerted: addr.alerted,
              trackWebsocket: addr.trackWebsocket,
              notify: normalizeNotify(addr.notify),
              monitor: addr.monitor
                ? {
                    chain_in: addr.monitor.chain_in,
                    chain_out: addr.monitor.chain_out,
                    mempool_in: addr.monitor.mempool_in,
                    mempool_out: addr.monitor.mempool_out,
                  }
                : desc.monitor
                ? {
                    chain_in: desc.monitor.chain_in,
                    chain_out: desc.monitor.chain_out,
                    mempool_in: desc.monitor.mempool_in,
                    mempool_out: desc.monitor.mempool_out,
                  }
                : memory.db.monitor,
            })),
          })),
        },
      ])
    ),
  };
  const json = JSON.stringify(cleanDb, null, 2);
  try {
    // Compare with the file itself, so an unchanged save leaves it alone while a
    // missing, partial or replaced file is still written again
    if (!fs.existsSync(dbFile) || fs.readFileSync(dbFile, "utf8") !== json) {
      writeDbFile(json);
    }
    return true;
  } catch (err) {
    console.error(`Failed to save ${dbFile}: ${err.message}`);
    return false;
  }
};

const memory = {
  state: {
    collections: {},
    websocketState: "DISCONNECTED",
    apiState: "UNKNOWN",
  },
  dirUI: path.join(__dirname, "../../client/build"),
  dbFile,
  dataDir,
  db: loadDb(),
  loadDb,
  saveDb,
};

export default memory;
