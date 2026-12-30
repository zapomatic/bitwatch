import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

const PING_MS = 25000;

const send = (socket, message) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(message);
};

export default (server, { maxPayload, verifyClient, onConnection }) => {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload, verifyClient });
  const sockets = new Map();
  const awaitingPong = new WeakSet();

  wss.on("connection", (socket, request) => {
    const id = randomUUID();
    const handlers = new Map();
    sockets.set(id, socket);
    socket.on("close", () => sockets.delete(id));
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => awaitingPong.delete(socket));
    socket.on("message", (raw, isBinary) => {
      if (isBinary) return socket.close(1003);

      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        return socket.close(1007);
      }
      const { event, data, id: ack } = message ?? {};
      const reply = Number.isSafeInteger(ack)
        ? (data) => send(socket, JSON.stringify({ ack, data }))
        : undefined;
      handlers.get(event)?.(data, reply);
    });

    onConnection({
      id,
      address: request.socket.remoteAddress || "",
      emit: (event, data) => send(socket, JSON.stringify({ event, data })),
      on: (event, handler) => handlers.set(event, handler),
    });
  });

  const heartbeat = JSON.stringify({ event: "ping" });
  const timer = setInterval(() => {
    for (const socket of sockets.values()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (awaitingPong.has(socket)) {
        socket.terminate();
        continue;
      }
      // Protocol ping checks the peer. The JSON ping reaches the browser code.
      awaitingPong.add(socket);
      socket.ping();
      send(socket, heartbeat);
    }
  }, PING_MS).unref();
  wss.once("close", () => clearInterval(timer));
  server.once("close", () => wss.close());

  return {
    emit(event, data) {
      // The payload can be the whole database: don't serialize it for nobody
      const listening = [...sockets.values()].some(
        (socket) => socket.readyState === WebSocket.OPEN
      );
      if (!listening) return;
      const message = JSON.stringify({ event, data });
      for (const socket of sockets.values()) send(socket, message);
    },
    to: (id) => ({
      emit: (event, data) => send(sockets.get(id), JSON.stringify({ event, data })),
    }),
  };
};
