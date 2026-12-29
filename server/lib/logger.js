import memory from "./memory.js";

const getTimestamp = () => new Date().toISOString();

const formatMessage = (message) => {
  return `[${getTimestamp()}] ${message}`;
};

const monitorIcons = {
  alert: "🔔",
  "auto-accept": "✅",
};
const logger = {
  // General purpose logging
  info: (message) => {
    console.log(`[${new Date().toISOString()}] ℹ️  ${message}`);
  },
  success: (message) => {
    console.log(`[${new Date().toISOString()}] ✅ ${message}`);
  },
  warning: (message) => {
    console.log(`[${new Date().toISOString()}] ⚠️  ${message}`);
  },
  error: (message) => {
    console.log(`[${new Date().toISOString()}] ❌ ${message}`);
  },
  debug: (message) => {
    if (memory.db.debugLogging) {
      console.log(`[${new Date().toISOString()}] 🔍 ${message}`);
    }
  },

  // Network and API related
  network: (message) => {
    console.log(`[${new Date().toISOString()}] 🌐 ${message}`);
  },
  data: (message) => console.log(formatMessage(`📊 ${message}`)),

  // WebSocket related
  websocket: (message) => {
    console.log(`[${new Date().toISOString()}] 🔌 ${message}`);
  },
  wsState: (message) => console.log(formatMessage(`🔄 ${message}`)),

  // Mempool related
  mempool: (message) => {
    console.log(`[${new Date().toISOString()}] 💭 ${message}`);
  },
  block: (message) => {
    console.log(`[${new Date().toISOString()}] 🧊 ${message}`);
  },
  transaction: (message) => console.log(formatMessage(`💸 ${message}`)),

  // System related
  system: (message) => console.log(formatMessage(`🚀 ${message}`)),
  telegram: (message) => console.log(formatMessage(`📱 ${message}`)),

  // Data processing
  processing: (message) => {
    console.log(`[${new Date().toISOString()}] ⚙️  ${message}`);
  },
  scan: (message) => {
    console.log(`[${new Date().toISOString()}] 🔄 ${message}`);
  },

  // Helper for error handling with callbacks
  errorCallback: (message, cb) => {
    console.log(`[${new Date().toISOString()}] ❌ ${message}`);
    if (cb && typeof cb === "function") {
      cb({ success: false, error: message });
    }
    return false;
  },
};

export default logger;

export const shortAddress = (address) =>
  typeof address === "string" && address.length > 10
    ? `${address.slice(0, 6)}...${address.slice(-4)}`
    : "(address unavailable)";

// Enough of an extended key to tell keys apart without revealing it
export const maskKey = (key) => `${key.slice(0, 8)}...${key.slice(-4)}`;

export const getMonitorLog = (monitor) => {
  return `monitor:${monitorIcons[monitor.chain_in]}/${
    monitorIcons[monitor.chain_out]
  }+${monitorIcons[monitor.mempool_in]}/${monitorIcons[monitor.mempool_out]}`;
};
