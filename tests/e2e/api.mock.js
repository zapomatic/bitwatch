// mock mempool.space api + websocket server

import { WebSocketServer } from "ws";
import http from "http";
import { URL } from "url";
import { apiPort } from "./lib/ports.js";

// State
let wss = null;
let httpServer = null;
let clients = new Set();
let trackedAddresses = new Set();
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
  clients.add(ws);
  log("info", "New client connected to mock mempool.space API");

  // Send initial mempool info
  ws.send(
    JSON.stringify({
      mempoolInfo: {
        size: 0,
        bytes: 0,
        usage: 0,
      },
    })
  );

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

const handleWebSocketMessage = (ws, message) => {
  // Handle track-address message used by wsTrackAddress
  if (message["track-address"]) {
    const address = message["track-address"];
    if (address === "stop") {
      trackedAddresses.clear();
      log("info", "Stopped tracking addresses");
      return;
    }

    trackedAddresses.add(address);
    log("info", `Tracking address: ${address}`);

    ws.send(
      JSON.stringify({
        "multi-address-transactions": {
          [address]: {
            confirmed: [],
            mempool: [],
          },
        },
      })
    );
  }

  // Handle track-addresses message
  if (message["track-addresses"]) {
    const addresses = message["track-addresses"];
    addresses.forEach((address) => trackedAddresses.add(address));
    log("info", `Tracking addresses: ${addresses.join(", ")}`);

    // Send initial transactions for tracked addresses
    addresses.forEach((address) => {
      ws.send(
        JSON.stringify({
          "multi-address-transactions": {
            [address]: {
              confirmed: [],
              mempool: [],
            },
          },
        })
      );
    });
  }

  // Handle untrack-addresses message
  if (message["untrack-addresses"]) {
    const addresses = message["untrack-addresses"];
    addresses.forEach((address) => trackedAddresses.delete(address));
    log("info", `Untracking addresses: ${addresses.join(", ")}`);
  }
};

// HTTP handlers
const handleHttpRequest = async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === "/test/tracked-addresses") {
      res.writeHead(200, responseHeaders);
      res.end(JSON.stringify({ addresses: [...trackedAddresses] }));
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
    httpServer.listen(port, () => {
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
const simulateTransaction = (tx) => {
  try {
    const relevantAddresses = new Set();

    // Check inputs
    if (Array.isArray(tx.vin)) {
      tx.vin.forEach((input) => {
        if (
          input?.prevout?.scriptpubkey_address &&
          trackedAddresses.has(input.prevout.scriptpubkey_address)
        ) {
          relevantAddresses.add(input.prevout.scriptpubkey_address);
        }
      });
    }

    // Check outputs
    if (Array.isArray(tx.vout)) {
      tx.vout.forEach((output) => {
        if (
          output?.scriptpubkey_address &&
          trackedAddresses.has(output.scriptpubkey_address)
        ) {
          relevantAddresses.add(output.scriptpubkey_address);
        }
      });
    }

    // If we found relevant addresses, send the transaction to all clients
    if (relevantAddresses.size > 0) {
      const message = JSON.stringify({ transactions: [tx] });
      clients.forEach((client) => {
        if (client.readyState === 1) {
          client.send(message);
        }
      });
    }
    return relevantAddresses.size;
  } catch (error) {
    log("error", `Error simulating transaction: ${error}`);
    throw error;
  }
};

// Start the server immediately
start(apiPort);

// Handle process termination
process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
