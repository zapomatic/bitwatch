import memory from "./memory.js";
import logger from "./logger.js";
import enqueue from "./queue/enqueue.js";
import emitState from "./emitState.js";
import socketIO from "../io/index.js";
import addAddress from "../io/addAddress.js";

const BALANCE_TYPES = [
  ["chain_in", "Chain In"],
  ["chain_out", "Chain Out"],
  ["mempool_in", "Mempool In"],
  ["mempool_out", "Mempool Out"],
];

const emptyBalance = {
  chain_in: 0,
  chain_out: 0,
  mempool_in: 0,
  mempool_out: 0,
};

export const escapeHtml = (value) =>
  `${value ?? ""}`
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const PUBLIC_MEMPOOL = "https://mempool.space";

// Render an address for a Telegram message per the integration settings:
// linkTarget "api" (default) links to the configured mempool instance,
// "public" links to mempool.space, and "none" leaves plain text.
export const formatAddressLink = (address) => {
  const target = memory.db.telegram?.linkTarget || "api";
  if (target === "none") return escapeHtml(address);
  const base =
    target === "public" ? PUBLIC_MEMPOOL : memory.db.api || PUBLIC_MEMPOOL;
  return `<a href="${escapeHtml(base)}/address/${escapeHtml(
    address
  )}">${escapeHtml(address)}</a>`;
};

// linkPreview defaults on; set false to stop Telegram unfurling address links.
export const getMessageOptions = () => ({
  parse_mode: "HTML",
  disable_web_page_preview: memory.db.telegram?.linkPreview === false,
});

export const formatSats = (sats) => {
  const numericSats = Number(sats) || 0;
  return `${numericSats.toLocaleString()} sats`;
};

const getCollectionItems = () =>
  Object.entries(memory.db.collections || {}).flatMap(
    ([collectionName, collection]) => {
      const rootAddresses = (collection.addresses || []).map((address) => ({
        collectionName,
        address,
      }));

      const extendedKeyAddresses = (collection.extendedKeys || []).flatMap(
        (extendedKey) =>
          (extendedKey.addresses || []).map((address) => ({
            collectionName,
            extendedKeyName: extendedKey.name,
            address,
          }))
      );

      const descriptorAddresses = (collection.descriptors || []).flatMap(
        (descriptor) =>
          (descriptor.addresses || []).map((address) => ({
            collectionName,
            descriptorName: descriptor.name,
            address,
          }))
      );

      return [
        ...rootAddresses,
        ...extendedKeyAddresses,
        ...descriptorAddresses,
      ];
    }
  );

const getItemPath = (item) =>
  [
    item.collectionName,
    item.extendedKeyName || item.descriptorName,
    item.address.name,
  ]
    .filter(Boolean)
    .join("/");

const getBalanceChanges = (address) => {
  if (!address.actual) return [];

  const actual = { ...emptyBalance, ...address.actual };
  const expected = { ...emptyBalance, ...address.expect };

  return BALANCE_TYPES.flatMap(([type, label]) => {
    if (actual[type] === expected[type]) return [];
    const diff = actual[type] - expected[type];
    return [
      {
        type,
        label,
        actual: actual[type],
        expected: expected[type],
        diff,
      },
    ];
  });
};

const findMatches = (query) => {
  const normalizedQuery = `${query || ""}`.trim().toLowerCase();
  if (!normalizedQuery) return [];

  const items = getCollectionItems();

  // Exact matches win, so a name that starts another name stays selectable.
  for (const getValue of [
    getItemPath,
    (item) => item.address.address,
    (item) => item.address.name,
  ]) {
    const exact = items.filter(
      (item) => `${getValue(item) || ""}`.toLowerCase() === normalizedQuery
    );
    if (exact.length) return exact;
  }

  return items.filter((item) => {
    const searchable = [
      item.address.address,
      item.address.name,
      item.collectionName,
      item.extendedKeyName,
      item.descriptorName,
      getItemPath(item),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });
};

const resolveSingleMatch = (query) => {
  const matches = findMatches(query);
  if (matches.length === 0) {
    return { error: `No address matched "${query}".` };
  }
  if (matches.length > 1) {
    const options = matches.slice(0, 8).map((item) => `- ${getItemPath(item)}`);
    return {
      error: `Multiple addresses matched "${query}". Try a full address or path.\n${options.join(
        "\n"
      )}`,
    };
  }
  return { item: matches[0] };
};

const formatChangeLines = (changes) =>
  changes.map(
    (change) =>
      `${change.label}: ${formatSats(change.expected)} -> ${formatSats(
        change.actual
      )} (${change.diff > 0 ? "+" : ""}${formatSats(change.diff)})`
  );

const acceptItem = (item) => {
  if (!item.address.actual) return false;
  item.address.expect = { ...emptyBalance, ...item.address.actual };
  item.address.alerted = {
    chain_in: false,
    chain_out: false,
    mempool_in: false,
    mempool_out: false,
  };
  return true;
};

// The reason can hold the API's whole error page, so cut it before escaping
// (cutting afterwards could split an HTML entity).
const formatFailureReason = (address) =>
  escapeHtml(`${address.errorMessage || "Unknown error"}`.slice(0, 200));

export const getTelegramHelp = () =>
  [
    "<b>Bitwatch Telegram commands</b>",
    "/status - show collection and pending-change summary",
    "/address &lt;name|address|path&gt; - show address details and balances",
    "/accept &lt;name|address|path&gt; - accept one address's current balance",
    "/accept all - accept all pending balance changes",
    "/addaddress &lt;collection&gt; | &lt;name&gt; | &lt;address&gt; - add a tracked address",
    "/refresh &lt;name|address|path&gt; - queue a balance refresh",
    "/backup - download the Bitwatch database",
  ].join("\n");

export const getStatusMessage = () => {
  const collections = Object.entries(memory.db.collections || {});
  const items = getCollectionItems();
  const pendingItems = items.filter(
    (item) => getBalanceChanges(item.address).length
  );
  const pendingLines = pendingItems
    .slice(0, 10)
    .map((item) => `- ${escapeHtml(getItemPath(item))}`);

  const failedItems = items.filter((item) => item.address.error);

  return [
    "<b>Bitwatch Status</b>",
    `Collections: ${collections.length}`,
    `Tracked addresses: ${items.length}`,
    `Pending changes: ${pendingItems.length}`,
    pendingLines.length ? "" : null,
    ...pendingLines,
    pendingItems.length > pendingLines.length
      ? `...and ${pendingItems.length - pendingLines.length} more`
      : null,
    ...(failedItems.length
      ? [
          "",
          `⚠️ Failed checks: ${failedItems.length} of ${items.length}`,
          formatFailureReason(failedItems[0].address),
        ]
      : []),
  ]
    .filter((line) => line !== null)
    .join("\n");
};

export const getAddressMessage = (query) => {
  const { item, error } = resolveSingleMatch(query);
  if (error) return { error };

  const actual = { ...emptyBalance, ...item.address.actual };
  const actualLines = item.address.actual
    ? [
        "<b>Actual</b>",
        ...BALANCE_TYPES.map(
          ([type, label]) => `${label}: ${formatSats(actual[type])}`
        ),
      ]
    : [
        item.address.error
          ? `Last check failed: ${formatFailureReason(item.address)}`
          : "Not checked yet",
      ];
  const expected = { ...emptyBalance, ...item.address.expect };
  const changes = getBalanceChanges(item.address);

  const lines = [
    `<b>${escapeHtml(getItemPath(item))}</b>`,
    formatAddressLink(item.address.address),
    "",
    ...actualLines,
    "",
    "<b>Expected</b>",
    ...BALANCE_TYPES.map(
      ([type, label]) => `${label}: ${formatSats(expected[type])}`
    ),
  ];

  if (changes.length) {
    lines.push("", "<b>Pending changes</b>", ...formatChangeLines(changes));
  }

  return { message: lines.join("\n") };
};

export const acceptChanges = (query) => {
  const normalizedQuery = `${query || ""}`.trim();
  if (!normalizedQuery) {
    return { error: "Usage: /accept <name|address|path> or /accept all" };
  }

  if (normalizedQuery.toLowerCase() === "all") {
    const items = getCollectionItems();
    const pendingItems = items.filter(
      (item) => getBalanceChanges(item.address).length
    );
    const skipped = items.filter((item) => !item.address.actual).length;
    pendingItems.forEach(acceptItem);
    if (pendingItems.length) {
      memory.saveDb();
      emitState({ collections: memory.db.collections });
    }
    logger.telegram(`Accepted ${pendingItems.length} Telegram balance changes`);
    const lines = [
      `Accepted ${pendingItems.length} pending balance change${
        pendingItems.length === 1 ? "" : "s"
      }.`,
    ];
    if (skipped) {
      lines.push(
        `Skipped ${skipped} address${
          skipped === 1 ? "" : "es"
        } whose balance could not be checked.`
      );
    }
    return { message: lines.join("\n") };
  }

  const { item, error } = resolveSingleMatch(normalizedQuery);
  if (error) return { error };

  if (!item.address.actual) {
    return {
      message: `${escapeHtml(
        getItemPath(item)
      )}: balance could not be checked, so nothing was accepted.`,
    };
  }

  const changes = getBalanceChanges(item.address);
  if (!changes.length) {
    return {
      message: `${escapeHtml(getItemPath(item))} has no pending changes.`,
    };
  }

  acceptItem(item);
  memory.saveDb();
  emitState({ collections: memory.db.collections });
  logger.telegram(`Accepted Telegram balance change for ${getItemPath(item)}`);
  return {
    message: `Accepted current balance for ${escapeHtml(getItemPath(item))}.`,
  };
};

export const addAddressFromCommand = async (text) => {
  const parts = `${text || ""}`
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length !== 3) {
    return {
      error: "Usage: /addaddress <collection> | <name> | <address>",
    };
  }

  const [collectionName, name, address] = parts;
  const result = await addAddress({
    data: { collectionName, name, address },
    io: socketIO.io,
  });
  if (result.error) return { error: result.error };

  logger.telegram(`Added Telegram address ${collectionName}/${name}`);
  return {
    message: `Added ${escapeHtml(collectionName)}/${escapeHtml(
      name
    )} and queued a balance refresh.`,
  };
};

export const refreshAddress = (query) => {
  const { item, error } = resolveSingleMatch(query);
  if (error) return { error };

  enqueue({
    collectionName: item.collectionName,
    extendedKeyName: item.extendedKeyName,
    descriptorName: item.descriptorName,
    address: item.address.address,
  });

  return { message: `Queued refresh for ${escapeHtml(getItemPath(item))}.` };
};
