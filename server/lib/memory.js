import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
const __dirname = path.dirname(__filename); // get the name of the directory

// Ensure data directory exists. It holds the Telegram token and watched keys, so
// only its owner may read it. An existing directory keeps its permissions.
const dataDir = process.env.DATA_DIR || path.join(__dirname, "../data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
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
    fs.writeFileSync(dbTmpFile, contents, { flush: true, mode: 0o600 });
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

// Older versions saved with the default permissions, and an interrupted save may
// have left its temporary file, which would pass its permissions on to db.json
try {
  fs.rmSync(dbTmpFile, { force: true });
  fs.chmodSync(dbFile, 0o600);
} catch {
  // Best effort: db.json may not exist yet, and some mounted filesystems do not
  // support chmod
}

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

  // Older databases lack per-address monitors and may hold live fields from
  // prereleases. Normalize them in memory the way a save would write them, so
  // balances are checked with the right settings before any save. Nothing is
  // written to disk here.
  if (
    db.collections &&
    typeof db.collections === "object" &&
    !Array.isArray(db.collections)
  ) {
    // The round trip gives each record its own monitor object
    db.collections = JSON.parse(
      JSON.stringify(toPersistedCollections(db.collections, db.monitor))
    );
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

// A chat ID pasted with stray whitespace still names the same chat. Missing and
// blank values come back as "".
export const trimChatId = (chatId) => String(chatId ?? "").trim();

// Persist a notification override as just `{ chatId }`, or drop it entirely
// when no chat ID is set (undefined values are omitted by JSON.stringify).
export const normalizeNotify = (notify) => {
  const chatId = trimChatId(notify?.chatId);
  return chatId ? { chatId } : undefined;
};

const pickMonitor = (monitor) => ({
  chain_in: monitor.chain_in,
  chain_out: monitor.chain_out,
  mempool_in: monitor.mempool_in,
  mempool_out: monitor.mempool_out,
});

const serializeAddress = (addr, fallbackMonitor, index) => ({
  address: addr.address,
  name: addr.name,
  index,
  expect: addr.expect,
  alerted: addr.alerted,
  trackWebsocket: addr.trackWebsocket,
  notify: normalizeNotify(addr.notify),
  monitor: addr.monitor ? pickMonitor(addr.monitor) : fallbackMonitor,
});

// The collections as db.json stores them: no ephemeral address fields, and a
// monitor filled in from the parent or the default where one is missing
export const toPersistedCollections = (collections, defaultMonitor) =>
  Object.fromEntries(
    Object.entries(collections).map(([name, collection]) => [
      name,
      {
        ...collection,
        notify: normalizeNotify(collection.notify),
        addresses: (collection.addresses ?? []).map((addr) =>
          serializeAddress(addr, defaultMonitor)
        ),
        extendedKeys: collection.extendedKeys?.map((extKey) => {
          const fallbackMonitor = extKey.monitor
            ? pickMonitor(extKey.monitor)
            : defaultMonitor;
          return {
            key: extKey.key,
            name: extKey.name,
            derivationPath: extKey.derivationPath,
            gapLimit: extKey.gapLimit,
            skip: extKey.skip,
            initialAddresses: extKey.initialAddresses,
            notify: normalizeNotify(extKey.notify),
            monitor: fallbackMonitor,
            addresses: (extKey.addresses ?? []).map((addr) =>
              serializeAddress(addr, fallbackMonitor, addr.index)
            ),
          };
        }),
        descriptors: collection.descriptors?.map((desc) => {
          const fallbackMonitor = desc.monitor
            ? pickMonitor(desc.monitor)
            : defaultMonitor;
          return {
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
            monitor: fallbackMonitor,
            addresses: (desc.addresses ?? []).map((addr) =>
              serializeAddress(addr, fallbackMonitor, addr.index)
            ),
          };
        }),
      },
    ])
  );

const saveDb = () => {
  // Create a clean copy of the database without ephemeral data
  const cleanDb = {
    ...memory.db,
    collections: toPersistedCollections(
      memory.db.collections,
      memory.db.monitor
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

// A shallow copy of every object and array under `value`, paired with its original
const snapshot = (value, saved = []) => {
  if (value && typeof value === "object") {
    saved.push([value, Array.isArray(value) ? [...value] : { ...value }]);
    Object.values(value).forEach((child) => snapshot(child, saved));
  }
  return saved;
};

// Put the contents back into the same objects, keeping their key order
const restore = (saved) => {
  for (const [target, copy] of saved) {
    if (Array.isArray(target)) {
      target.splice(0, target.length, ...copy);
    } else {
      for (const key of Object.keys(target)) delete target[key];
      Object.assign(target, copy);
    }
  }
};

// Apply a change to memory.db and save it. Returns false, or throws, with
// memory.db as it was before. Records keep their identity: the queue and alerts
// in flight hold references to them. `mutate` must be synchronous, and side
// effects belong after a true result.
const commit = (mutate) => {
  const saved = snapshot(memory.db);
  let committed = false;
  try {
    mutate();
    committed = memory.saveDb();
    return committed;
  } finally {
    if (!committed) restore(saved);
  }
};

// The named collection, created empty when there is none
const ensureCollection = (name) =>
  (memory.db.collections[name] ??= {
    addresses: [],
    extendedKeys: [],
    descriptors: [],
  });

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
  commit,
  ensureCollection,
};

export default memory;
