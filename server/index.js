"use strict";

import express from "express";
import http from "http";
import socketIO from "./io/index.js";
import memory from "./lib/memory.js";
import mempool from "./lib/mempool.js";
import telegram from "./lib/telegram.js";
import logger from "./lib/logger.js";
import runQueue from "./lib/queue/run.js";
import repairTaprootAddresses from "./lib/repairTaprootAddresses.js";

const app = express();
const server = http.createServer(app);

app.use(express.static(memory.dirUI));

// Add catch-all route for client-side routing
app.use((req, res) => {
  res.sendFile("index.html", { root: memory.dirUI });
});

// Node is process 1 in the Docker image, where stop signals are ignored unless
// handled. Exiting at once is safe: database writes are synchronous.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => process.exit(0));
}

// Fix stored addresses before anything reads or monitors them
if (repairTaprootAddresses(memory.db.collections)) {
  memory.saveDb();
}

const PORT = process.env.PORT || 3117;
server.listen(PORT, () => {
  logger.system(`Server listening on port ${PORT}`);
  socketIO.init(server);

  // Only initialize Telegram if not in test mode
  if (process.env.NODE_ENV !== "test") {
    telegram.init();
  }

  runQueue();

  // Initialize mempool after socket.io is set up
  logger.info("Initializing mempool websocket connection...");
  mempool
    .init(socketIO.io)
    .then((__ws) => {
      logger.success("Mempool websocket initialized");
    })
    .catch((err) => {
      logger.error("Failed to initialize mempool websocket: " + err);
    });
});
