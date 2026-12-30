import { once } from "node:events";
import { WebSocket } from "ws";

const timeout = () => globalThis.AbortSignal.timeout(5000);

export const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening", { signal: timeout() });
  return `ws://127.0.0.1:${server.address().port}/ws`;
};

export const connect = async (t, url, options) => {
  const ws = new WebSocket(url, options);
  t.after(async () => {
    if (ws.readyState === WebSocket.CLOSED) return;
    const closed = once(ws, "close", { signal: timeout() });
    ws.terminate();
    await closed;
  });
  await once(ws, "open", { signal: timeout() });
  return ws;
};

export const waitForMessage = (ws, matches) => {
  const signal = timeout();
  return new Promise((resolve, reject) => {
    const onMessage = (raw) => {
      const message = JSON.parse(raw);
      if (!matches(message)) return;
      ws.off("message", onMessage);
      signal.removeEventListener("abort", onTimeout);
      resolve(message);
    };
    const onTimeout = () => {
      ws.off("message", onMessage);
      reject(new Error("Timed out waiting for WebSocket message"));
    };
    ws.on("message", onMessage);
    signal.addEventListener("abort", onTimeout, { once: true });
  });
};

export const emitWithAck = async (ws, id, event, data) => {
  const reply = waitForMessage(ws, (message) => message.ack === id);
  ws.send(JSON.stringify({ event, data, id }));
  return (await reply).data;
};
