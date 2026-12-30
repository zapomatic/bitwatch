// mock mempool.space api + websocket server

import { WebSocketServer } from "ws";
import http from "http";
import { URL } from "url";
import { apiPort } from "./lib/ports.js";

// State
let wss = null;
let httpServer = null;
let clients = new Map(); // client -> addresses it tracks
let testResponses = new Map(); // Store test responses per address

const responseHeaders = { "Content-Type": "application/json" };

const readJsonBody = (req) =>
  new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });

const log = (level, message) => {
  const timestamp = new Date().toISOString();
  console.log(`[mockAPI] [${timestamp}] [${level}] ${message}`);
};

// WebSocket handlers
const handleWebSocketConnection = (ws) => {
  clients.set(ws, []);
  log("info", "New client connected to mock mempool.space API");

  // Handle messages
  ws.on("message", (data) => {
    try {
      const message = JSON.parse(data);
      handleWebSocketMessage(ws, message);
    } catch (error) {
      log("error", `Error handling message: ${error}`);
    }
  });

  // Handle client disconnect
  ws.on("close", () => {
    clients.delete(ws);
    log("info", "Client disconnected from mock mempool.space API");
  });

  // Handle errors
  ws.on("error", (error) => {
    log("error", `WebSocket error: ${error}`);
  });
};

// Mirrors the real protocol: each track-addresses message replaces the client's
// list and gets no reply until a transaction touches one of those addresses
const handleWebSocketMessage = (ws, message) => {
  if (message.action === "init") {
    ws.send(JSON.stringify({ mempoolInfo: { size: 0, bytes: 0, usage: 0 } }));
  }

  if (message["track-addresses"]) {
    clients.set(ws, message["track-addresses"]);
    log("info", `Tracking addresses: ${message["track-addresses"].join(", ")}`);
  }
};

// HTTP handlers
const handleHttpRequest = async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === "/test/tracked-addresses") {
      res.writeHead(200, responseHeaders);
      res.end(JSON.stringify({ addresses: [...clients.values()].flat() }));
      return;
    }

    if (url.pathname === "/test/simulate-transaction") {
      const { tx } = await readJsonBody(req);
      if (!tx) {
        res.writeHead(400, responseHeaders);
        res.end(JSON.stringify({ error: "Missing tx" }));
        return;
      }

      const delivered = simulateTransaction(tx);
      res.writeHead(200, responseHeaders);
      res.end(JSON.stringify({ delivered }));
      return;
    }

    // Handle /api/address/:address endpoint
    if (url.pathname.startsWith("/api/address/")) {
      const address = url.pathname.split("/").pop();

      // Check for test response header
      const testResponse = req.headers["x-test-response"];
      if (testResponse) {
        log("testResponses:saved", `${address}: ${testResponse}`);
        // Store the test response for future requests
        testResponses.set(address, testResponse);
        res.writeHead(200, responseHeaders);
        res.end(testResponse);
        return;
      }

      // If we have a stored test response for this address, return it
      if (testResponses.has(address)) {
        const response = testResponses.get(address);
        log("testResponses:cached", `${address}: ${response}`);
        res.writeHead(200, responseHeaders);
        res.end(response);
        return;
      }

      // Otherwise return zero balance
      const zeroBalance = JSON.stringify({
        chain_stats: {
          funded_txo_count: 0,
          funded_txo_sum: 0,
          spent_txo_count: 0,
          spent_txo_sum: 0,
        },
        mempool_stats: {
          funded_txo_count: 0,
          funded_txo_sum: 0,
          spent_txo_count: 0,
          spent_txo_sum: 0,
        },
      });
      res.writeHead(200, responseHeaders);
      res.end(zeroBalance);
      return;
    }

    // Handle /api/v1/ws endpoint
    if (url.pathname === "/api/v1/ws") {
      res.writeHead(200, responseHeaders);
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }

    // Handle unknown endpoints
    res.writeHead(404, responseHeaders);
    res.end(JSON.stringify({ error: "Not found" }));
  } catch (error) {
    log("error", `Error handling HTTP request: ${error}`);
    res.writeHead(500, responseHeaders);
    res.end(JSON.stringify({ error: "Internal server error" }));
  }
};

// Server lifecycle
const start = (port) => {
  try {
    // Create HTTP server
    httpServer = http.createServer(handleHttpRequest);

    // Handle HTTP server errors
    httpServer.on("error", (error) => {
      log("error", `HTTP server error: ${error}`);
    });

    // Create WebSocket server
    wss = new WebSocketServer({ server: httpServer });
    log("info", `Mock mempool.space API server started on port ${port}`);

    wss.on("connection", handleWebSocketConnection);

    // Handle WebSocket server errors
    wss.on("error", (error) => {
      log("error", `WebSocket server error: ${error}`);
    });

    // Start the server
    httpServer.listen(port, "127.0.0.1", () => {
      log("info", `Server listening on port ${port}`);
    });
  } catch (error) {
    log("error", `Error starting server: ${error}`);
    throw error;
  }
};

const stop = () => {
  try {
    if (wss) {
      wss.close();
      wss = null;
    }
    if (httpServer) {
      httpServer.close();
      httpServer = null;
    }
    clients.clear();
    log("info", "Mock mempool.space API server stopped");
  } catch (error) {
    log("error", `Error stopping server: ${error}`);
    throw error;
  }
};

// Helper functions
const emptyStats = () => ({
  chain_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
  mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
});

// Later balance requests must include the transaction, as the real API would
const addToMempoolBalance = (tx, address) => {
  const stats = testResponses.has(address)
    ? JSON.parse(testResponses.get(address))
    : emptyStats();
  for (const { prevout } of tx.vin || []) {
    if (prevout?.scriptpubkey_address === address) {
      stats.mempool_stats.spent_txo_sum += prevout.value;
    }
  }
  for (const output of tx.vout || []) {
    if (output.scriptpubkey_address === address) {
      stats.mempool_stats.funded_txo_sum += output.value;
    }
  }
  testResponses.set(address, JSON.stringify(stats));
};

const simulateTransaction = (tx) => {
  const touched = new Set([
    ...(tx.vin || []).map((input) => input.prevout?.scriptpubkey_address),
    ...(tx.vout || []).map((output) => output.scriptpubkey_address),
  ]);
  const delivered = new Set();

  clients.forEach((tracked, client) => {
    const addresses = tracked.filter((address) => touched.has(address));
    if (client.readyState !== 1 || !addresses.length) return;
    addresses.forEach((address) => delivered.add(address));
    client.send(
      JSON.stringify({
        "multi-address-transactions": Object.fromEntries(
          addresses.map((address) => [
            address,
            { mempool: [tx], confirmed: [], removed: [] },
          ])
        ),
      })
    );
  });

  delivered.forEach((address) => addToMempoolBalance(tx, address));
  return delivered.size;
};

// Start the server immediately
start(apiPort);

// Handle process termination
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stop();
    process.exit(0);
  });
}
