import createWsServer from "../lib/wsServer.js";
import memory from "../lib/memory.js";
import logger from "../lib/logger.js";
import isAllowedOrigin, { isAllowedHost } from "../lib/isAllowedOrigin.js";
import handlers from "./handlers.js";

const socketIO = {
  io: null,
  init: (server) => {
    if (socketIO.io) return socketIO.io;

    socketIO.io = createWsServer(server, {
      maxPayload: 100e6,
      // Refuses other websites. The cors option would not cover WebSockets.
      verifyClient: ({ req }) => {
        const allowed = isAllowedOrigin(req.headers);
        if (!allowed) {
          const { origin, host } = req.headers;
          logger.warning(
            `Refused socket connection from origin ${origin} (host ${host})${
              isAllowedHost(host)
                ? ""
                : ". If this is your own domain, add it to ALLOWED_HOSTS"
            }`
          );
        }
        return allowed;
      },
      onConnection,
    });
    return socketIO.io;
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

function onConnection(socket) {
  const socketID = socket.id;
  const ip = socket.address.replace("::ffff:", "");
  logger.websocket(`Socket connected from ${ip} (ID: ${socketID})`);

  socket.emit("updateState", {
    collections: memory.db.collections,
    monitor: memory.db.monitor,
  });

  for (const [event, handler] of Object.entries(handlers())) {
    socket.on(event, async (data = {}, reply) => {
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
      let result;
      try {
        result = await handler(handlerData);
      } catch (error) {
        logger.error(`socket.on ${event} failed: ${error?.message ?? error}`);
        reply?.({ error: error?.message || "Unexpected server error" });
        return;
      }
      reply?.(result || {});
    });
  }
}

export default socketIO;
