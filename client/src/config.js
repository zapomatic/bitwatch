export const DEFAULT_GAP_LIMIT = 2;
export const DEFAULT_INITIAL_ADDRESSES = 5;
export const DEFAULT_SKIP_ADDRESSES = 0;

export const DEFAULT_CONFIG = {
  api: "https://mempool.space",
  mempoolUI: "",
  apiParallelLimit: 1,
  apiDelay: 2000,
  debugLogging: false,
};

export const PRIVATE_CONFIG = {
  api: "http://10.21.21.26:3006",
  mempoolUI: "", // Blank: this hostname on port 3006
  apiParallelLimit: 10,
  apiDelay: 5000,
  debugLogging: false,
};

// Base URL for address links. A blank Mempool UI follows the API Endpoint,
// except for Umbrel's internal address, which a browser cannot reach.
// Settings saved by older versions may have whitespace or trailing slashes
const normalizeUrl = (value) =>
  `${value ?? ""}`.trim().replace(/(?<!\/)\/+$/, "");

export const getExplorerUrl = (settings, hostname) => {
  const mempoolUI = normalizeUrl(settings.mempoolUI);
  if (mempoolUI) return mempoolUI;
  const api = normalizeUrl(settings.api);
  if (api.includes("10.21.21.26")) return `http://${hostname}:3006`;
  return api || DEFAULT_CONFIG.api;
};

export const DEFAULT_EXPECTED_BALANCES = {
  chain_in: 0,
  chain_out: 0,
  mempool_in: 0,
  mempool_out: 0,
};

export const ADDRESS_DISPLAY_LENGTH = 15; // Number of characters to show before truncating
export const ADDRESS_COPY_TIMEOUT = 1500; // Time in ms to show "Copied!" message

// System monitor settings. Alert on every direction by default: self-hosted
// mempool backed by Fulcrum/electrum reports spends as a reduced chain_in
// rather than a chain_out, so ignoring inputs would miss outgoing funds.
export const defaultMonitorSettings = {
  chain_in: "alert",
  chain_out: "alert",
  mempool_in: "alert",
  mempool_out: "alert",
};

// Default form configurations
export const DEFAULT_ADDRESS_FORM = {
  name: "",
  address: "",
  expect: DEFAULT_EXPECTED_BALANCES,
  monitor: defaultMonitorSettings,
};

export const DEFAULT_EXTENDED_KEY_FORM = {
  name: "",
  key: "",
  gapLimit: DEFAULT_GAP_LIMIT,
  initialAddresses: DEFAULT_INITIAL_ADDRESSES,
  derivationPath: "",
  skip: DEFAULT_SKIP_ADDRESSES,
  monitor: defaultMonitorSettings,
};

export const DEFAULT_DESCRIPTOR_FORM = {
  name: "",
  descriptor: "",
  gapLimit: DEFAULT_GAP_LIMIT,
  initialAddresses: DEFAULT_INITIAL_ADDRESSES,
  skip: DEFAULT_SKIP_ADDRESSES,
  monitor: defaultMonitorSettings,
};
