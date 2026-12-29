import { Server as io } from "socket.io";
import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import isAllowedOrigin from "../lib/isAllowedOrigin.js";
import handlers from "./handlers.js";

const socketIO = {
  io: null,
  init: (server) => {
    if (socketIO.io) return socketIO.io;

    socketIO.io = new io(server, {
      maxHttpBufferSize: 100e6,
      // Refuses other websites. The cors option would not cover WebSockets.
      allowRequest: (req, callback) => {
        const allowed = isAllowedOrigin(req.headers);
        if (!allowed) {
          const { origin, host } = req.headers;
          logger.warning(
            `Refused socket connection from origin ${origin} (host ${host})`
          );
        }
        callback(null, allowed);
      },
    });

    socketIO.io.on("connection", function (socket) {
      const socketID = socket.id;
      const ip = socket.handshake.address.replace("::ffff:", "");
      logger.websocket(`Socket connected from ${ip} (ID: ${socketID})`);

      // Send initial state on connection
      socket.emit("updateState", {
        collections: memory.db.collections,
        monitor: memory.db.monitor,
      });

      // Register handlers
      Object.entries(handlers()).forEach(([event, handler]) => {
        // logger.debug(`Registering handler for ${event}`);
        socket.on(event, async (data = {}, cb) => {
          // Names only: values can hold extended keys and the Telegram token
          logger.debug(
            `socket.on ${event}: collection ${
              data?.collectionName ?? data?.oldName ?? "-"
            }, fields ${Object.keys(data || {}).join(", ")}`
          );
          const handlerData = {
            data: { ...(data || {}) },
            socketID,
            io: socketIO.io,
          };
          // A handler that throws must not become an unhandled rejection, which ends
          // the process. Report the failure to the client instead.
          let result;
          try {
            result = await handler(handlerData);
          } catch (error) {
            logger.error(`socket.on ${event} failed: ${error?.message ?? error}`);
            cb && cb({ error: error?.message || "Unexpected server error" });
            return;
          }
          cb && cb(result || {});
        });
      });
    });
  },
  // Add method to emit clean state
  emitState: () => {
    if (socketIO.io) {
      socketIO.io.emit("updateState", {
        collections: memory.db.collections,
        monitor: memory.db.monitor,
      });
    }
  },
};

export default socketIO;
