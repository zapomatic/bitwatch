import memory from "./memory.js";
import logger from "./logger.js";
import getCollectionItems from "./getCollectionItems.js";
import enqueue from "./queue/enqueue.js";
import mempoolJS from "@mempool/mempool.js";
import { URL } from "url";
import { isDeepStrictEqual } from "util";

let mempoolClient = null;
let subscribedAddresses = []; // list last sent on this connection
let maxTrackedAddresses = Infinity; // learned from the server's error reply
let ws = null;
let reconnectAttempts = 0;
let reconnectTimeout;
let connectionTimeout;
const MAX_RECONNECT_ATTEMPTS = 10;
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
      getCollectionItems()
        .filter(({ address }) => address.trackWebsocket)
        .map(({ address }) => address.address)
    ),
  ].slice(0, maxTrackedAddresses);

  if (isDeepStrictEqual(addresses, subscribedAddresses)) return true;

  logger.network(`Tracking ${addresses.length} address(es) over websocket`);
  // Each message replaces the server's previous list
  mempoolClient.bitcoin.websocket.wsTrackAddresses(ws, addresses);
  subscribedAddresses = addresses;
  return true;
};

// Over its limit, the server tracks nothing: resend as many as it allows.
// The rest keep updating through the polling queue.
const handleTrackingError = (message) => {
  logger.warning(`Error tracking addresses: ${message}`);
  const max = Number(/maximum of (\d+)/.exec(message)?.[1]);
  if (!(max < subscribedAddresses.length)) return;
  maxTrackedAddresses = max;
  subscribedAddresses = [];
  updateTrackedAddresses();
};

// The server only sends new transactions, which cannot be added up into a
// balance, so re-check each named address ahead of the rest of the queue
const recheckAddresses = (named) => {
  for (const { address, ...location } of getCollectionItems()) {
    if (Object.hasOwn(named, address.address)) {
      enqueue({ ...location, address: address.address }, { first: true });
    }
  }
};

const updateWebSocketState = (io, state) => {
  logger.info(`Updating WebSocket state to: ${state}`);
  memory.state.websocketState = state;
  // Emit to all connected clients immediately
  io.emit("updateState", {
    collections: memory.db.collections,
    websocketState: state,
  });
};

const closeWebSocket = () => {
  clearTimeout(connectionTimeout);
  isConnecting = false;
  isReady = false;
  subscribedAddresses = [];
  maxTrackedAddresses = Infinity;

  const socket = ws;
  ws = null;
  if (socket) {
    socket.removeAllListeners();
    // Closing a socket during its handshake emits an error in ws.
    socket.on("error", () => {});
    socket.close();
  }
};

const setupWebSocket = (io) => {
  if (isConnecting) {
    logger.warning("Already attempting to connect, skipping...");
    return false;
  }

  isConnecting = true;
  isReady = false;
  logger.info("Setting up new websocket connection...");
  updateWebSocketState(io, "CONNECTING");

  logger.info("Creating new mempool websocket...");
  ws = mempoolClient.bitcoin.websocket.wsInit();
  if (!ws) {
    logger.error("Failed to create websocket");
    closeWebSocket();
    updateWebSocketState(io, "ERROR");
    handleDisconnect(io);
    return false;
  }

  logger.success(`Websocket created, initial state: ${getWebSocketState(ws)}`);

  connectionTimeout = setTimeout(() => {
    logger.error("WebSocket connection timeout - no open event received");
    closeWebSocket();
    handleDisconnect(io);
  }, 10000); // 10 second timeout

  ws.addEventListener("open", async () => {
    clearTimeout(connectionTimeout);
    logger.success(
      `Connected to Mempool WebSocket (state: ${getWebSocketState(ws)})`
    );
    isConnecting = false;
    reconnectAttempts = 0;
    updateWebSocketState(io, "CONNECTED");
  });

  ws.addEventListener("message", async (event) => {
    const data = JSON.parse(event.data);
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
      recheckAddresses(data["multi-address-transactions"]);
      return;
    }

    // Handle block updates
    if (data.block) {
      logger.block(`New block: ${JSON.stringify(data.block)}`);
      io.emit("updateState", { collections: memory.db.collections });
      return;
    }

    // Log any unhandled message types
    logger.debug(`ignoring message type: ${messageType}`);
  });

  ws.addEventListener("error", (error) => {
    logger.error(`Mempool WebSocket error: ${error.message}`);
    logger.error(`Websocket state at error: ${getWebSocketState(ws)}`);
    closeWebSocket();
    updateWebSocketState(io, "ERROR");
    handleDisconnect(io);
  });

  ws.addEventListener("close", (event) => {
    logger.websocket(
      `Mempool WebSocket connection closed (code: ${event.code}, reason: ${event.reason})`
    );
    logger.websocket(`Final websocket state: ${getWebSocketState(ws)}`);
    closeWebSocket();
    updateWebSocketState(io, "DISCONNECTED");
    handleDisconnect(io);
  });

  return true;
};

const handleDisconnect = (io) => {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    logger.error("Max reconnection attempts reached. Giving up.");
    return;
  }

  reconnectAttempts++;
  logger.info(
    `Attempting to reconnect (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`
  );

  reconnectTimeout = setTimeout(() => {
    setupWebSocket(io);
  }, RECONNECT_DELAY);
  reconnectTimeout.unref();
};

const buildClient = () => {
  // Parse the API URL from the database configuration
  const apiUrl = new URL(memory.db.api);
  const hostname = apiUrl.hostname + (apiUrl.port ? `:${apiUrl.port}` : "");
  const protocol = apiUrl.protocol === "https:" ? "wss" : "ws";

  // Construct and log the full WebSocket URL
  const wsUrl = `${protocol}://${hostname}/api/v1/ws`;
  logger.network(`Mempool websocket: ${wsUrl}`);

  return mempoolJS({
    hostname,
    network: "bitcoin",
    protocol,
  });
};

const reconnect = (io) => {
  clearTimeout(reconnectTimeout);
  closeWebSocket();
  reconnectAttempts = 0;
  mempoolClient = buildClient();
  return setupWebSocket(io);
};

const init = async (io) => {
  if (!io) {
    logger.error("Socket.io instance not provided to mempool module");
    return null;
  }

  logger.info("Initializing mempool client...");
  mempoolClient = buildClient();
  if (!mempoolClient) {
    logger.error("Failed to initialize mempool client");
    return null;
  }

  const wsSetupResult = setupWebSocket(io);
  if (!wsSetupResult) {
    logger.error("Failed to setup websocket");
    return null;
  }

  return mempoolClient;
};

export default {
  init,
  reconnect,
  updateTrackedAddresses,
};
