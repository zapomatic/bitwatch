import memory from "./memory.js";
import logger from "./logger.js";
import listAddresses from "./listAddresses.js";
import enqueue from "./queue/enqueue.js";
import queue from "./queue/index.js";
import { canonicalAddress } from "./bitcoin.js";
import { URL } from "url";
import { trimTrailingSlashes } from "./normalizeUrl.js";
import { isDeepStrictEqual } from "util";

let subscribedAddresses = []; // list last sent on this connection
let maxTrackedAddresses = Infinity; // learned from the server's error reply
let ws = null;
let wsListeners;
let reconnectTimeout;
let connectionTimeout;
const RECONNECT_DELAY = 10000; // 10 seconds
let isConnecting = false;
let isReady = false;

const getWebSocketState = (ws) => {
  if (!ws) return "NO_WEBSOCKET";
  switch (ws.readyState) {
    case 0:
      return "CONNECTING";
    case 1:
      return "OPEN";
    case 2:
      return "CLOSING";
    case 3:
      return "CLOSED";
    default:
      return "UNKNOWN";
  }
};

// Call after any change to which addresses have live tracking turned on
const updateTrackedAddresses = () => {
  // A new connection subscribes once it is ready
  if (!isReady || ws?.readyState !== 1) return false;

  const addresses = [
    ...new Set(
      listAddresses()
        .filter(({ address }) => address.trackWebsocket)
        .map(({ address }) => canonicalAddress(address.address))
    ),
  ].slice(0, maxTrackedAddresses);

  if (isDeepStrictEqual(addresses, subscribedAddresses)) return true;

  logger.network(`Tracking ${addresses.length} address(es) over websocket`);
  // Each message replaces the server's previous list
  ws.send(JSON.stringify({ "track-addresses": addresses }));
  subscribedAddresses = addresses;
  return true;
};

// Over its limit, the server tracks nothing: resend as many as it allows.
// The rest keep updating through the polling queue.
const handleTrackingError = (message) => {
  logger.warning("Mempool websocket reported an address tracking error");
  const max = Number(/maximum of (\d+)/.exec(message)?.[1]);
  if (!(max < subscribedAddresses.length)) return;
  maxTrackedAddresses = max;
  subscribedAddresses = [];
  updateTrackedAddresses();
};

// The server only sends new transactions, which cannot be added up into a
// balance, so re-check each named address ahead of the rest of the queue
const recheckAddresses = (io, named) => {
  let matched = false;
  for (const { address, ...location } of listAddresses()) {
    // Enqueue the stored spelling, which is what the record is found by
    if (Object.hasOwn(named, canonicalAddress(address.address))) {
      enqueue(
        { ...location, address: address.address },
        { first: true, emit: false }
      );
      matched = true;
    }
  }
  // One update for the whole message: each one carries the entire database
  if (matched) {
    io.emit("updateState", {
      collections: memory.db.collections,
      queueLength: queue.items.length,
    });
  }
};

const updateWebSocketState = (io, state) => {
  logger.info(`Updating WebSocket state to: ${state}`);
  memory.state.websocketState = state;
  // Emit to all connected clients immediately
  io.emit("updateState", { websocketState: state });
};

const closeWebSocket = () => {
  clearTimeout(connectionTimeout);
  isConnecting = false;
  isReady = false;
  subscribedAddresses = [];
  maxTrackedAddresses = Infinity;

  wsListeners?.abort();
  wsListeners = undefined;
  ws?.close();
  ws = null;
};

const setupWebSocket = (io, wsUrl) => {
  if (isConnecting) {
    logger.warning("Already attempting to connect, skipping...");
    return false;
  }

  isConnecting = true;
  isReady = false;
  logger.info("Setting up new websocket connection...");
  updateWebSocketState(io, "CONNECTING");

  logger.info("Creating new mempool websocket...");
  ws = new WebSocket(wsUrl);
  wsListeners = new AbortController();
  const listenerOptions = { signal: wsListeners.signal };

  logger.success(`Websocket created, initial state: ${getWebSocketState(ws)}`);

  connectionTimeout = setTimeout(() => {
    logger.error("WebSocket connection timeout - no open event received");
    handleDisconnect(io, wsUrl, "ERROR");
  }, 10000); // 10 second timeout

  ws.addEventListener("open", () => {
    clearTimeout(connectionTimeout);
    ws.send(JSON.stringify({ action: "init" }));
    logger.success(
      `Connected to Mempool WebSocket (state: ${getWebSocketState(ws)})`
    );
    isConnecting = false;
    updateWebSocketState(io, "CONNECTED");
  }, listenerOptions);

  ws.addEventListener("message", (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      data = null; // a proxy or error page can send text that is not JSON
    }
    if (!data) {
      logger.error("Failed to parse websocket message");
      return;
    }

    const messageType = Object.keys(data)[0];
    // logger.info(`Received websocket message: ${messageType}`);

    // Handle mempoolInfo message - this indicates the connection is ready
    if (data.mempoolInfo) {
      logger.info(`Received mempool info, connection is ready`);
      isReady = true;
      // Update tracked addresses now that connection is ready
      updateTrackedAddresses();
      return;
    }

    // Handle track-addresses-error message
    if (data["track-addresses-error"]) {
      handleTrackingError(data["track-addresses-error"]);
      return;
    }

    // Only process other messages if we're ready
    if (!isReady) {
      logger.warning(
        `Ignoring message before connection is ready (state: ${getWebSocketState(
          ws
        )})`
      );
      return;
    }

    // New or newly confirmed transactions for tracked addresses
    if (data["multi-address-transactions"]) {
      recheckAddresses(io, data["multi-address-transactions"]);
      return;
    }

    // Handle block updates
    if (data.block) {
      logger.block(`New block: ${data.block.height ?? "unknown"}`);
      return;
    }

    // Log any unhandled message types
    logger.debug(`ignoring message type: ${messageType}`);
  }, listenerOptions);

  ws.addEventListener("error", (error) => {
    logger.error(`Mempool WebSocket error: ${error.message || "Connection failed"}`);
    logger.error(`Websocket state at error: ${getWebSocketState(ws)}`);
    handleDisconnect(io, wsUrl, "ERROR");
  }, listenerOptions);

  ws.addEventListener("close", (event) => {
    logger.websocket(
      `Mempool WebSocket connection closed (code: ${event.code}, reason: ${event.reason})`
    );
    logger.websocket(`Final websocket state: ${getWebSocketState(ws)}`);
    handleDisconnect(io, wsUrl, "DISCONNECTED");
  }, listenerOptions);

  return true;
};

// Every way a connection can fail ends here. The teardown removes the socket's
// listeners and timeout, so each socket schedules only one reconnect.
const handleDisconnect = (io, wsUrl, state) => {
  closeWebSocket();
  updateWebSocketState(io, state);
  logger.info(`Reconnecting in ${RECONNECT_DELAY / 1000} seconds...`);
  reconnectTimeout = setTimeout(() => setupWebSocket(io, wsUrl), RECONNECT_DELAY);
  reconnectTimeout.unref();
};

const buildWebSocketUrl = () => {
  // Parse the API URL from the database configuration
  const apiUrl = new URL(memory.db.api);
  const protocol = apiUrl.protocol === "https:" ? "wss" : "ws";

  // Construct and log the full WebSocket URL
  const wsUrl = `${protocol}://${apiUrl.host}${trimTrailingSlashes(apiUrl.pathname)}/api/v1/ws`;
  logger.network(`Mempool websocket: ${wsUrl}`);

  return wsUrl;
};

const reconnect = (io) => {
  clearTimeout(reconnectTimeout);
  closeWebSocket();
  return setupWebSocket(io, buildWebSocketUrl());
};

const init = async (io) => {
  if (!io) {
    logger.error("WebSocket broadcaster not provided to mempool module");
    return null;
  }

  logger.info("Initializing mempool websocket...");
  const wsSetupResult = setupWebSocket(io, buildWebSocketUrl());
  if (!wsSetupResult) {
    logger.error("Failed to setup websocket");
    return null;
  }

  return ws;
};

export default {
  init,
  reconnect,
  updateTrackedAddresses,
};
