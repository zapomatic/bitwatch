const STALE_MS = 45000;
const INITIAL_DELAY_MS = 1000;
const MAX_DELAY_MS = 5000;

export const createSocket = (url) => {
  const listeners = new Map();
  const acks = new Map();
  const outbox = [];
  let ws;
  let retryTimer;
  let staleTimer;
  let closed = false;
  let nextId = 0;
  let delay = INITIAL_DELAY_MS;

  const fire = (event, data) => {
    for (const fn of listeners.get(event) ?? []) fn(data);
  };
  const send = ({ message, id, callback }) => {
    ws.send(message);
    if (callback) acks.set(id, callback);
  };

  const connect = () => {
    const socket = new window.WebSocket(url);
    ws = socket;
    let opened = false;

    const finish = () => {
      if (ws !== socket) return;
      ws = undefined;
      clearTimeout(staleTimer);
      // Sent requests may have already changed server state. Only replay the outbox.
      acks.clear();
      if (!closed) {
        retryTimer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_DELAY_MS);
      }
      if (opened) fire("disconnect");
    };
    const touch = () => {
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => {
        socket.close();
        // Waiting for the close handshake would delay recovery on a dead link.
        finish();
      }, STALE_MS);
    };

    socket.onopen = () => {
      if (ws !== socket || closed) return;
      opened = true;
      delay = INITIAL_DELAY_MS;
      touch();
      for (const entry of outbox.splice(0)) send(entry);
      fire("connect");
    };
    socket.onmessage = ({ data }) => {
      if (ws !== socket || closed) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (!message) return;
      if (typeof message.event === "string") {
        touch();
        fire(message.event, message.data);
      } else if (Number.isSafeInteger(message.ack)) {
        touch();
        const callback = acks.get(message.ack);
        acks.delete(message.ack);
        callback?.(message.data);
      }
    };
    socket.onclose = finish;
    touch();
  };
  connect();

  return {
    emit(event, data, callback) {
      if (closed) return;
      const id = callback ? nextId++ : undefined;
      const entry = { message: JSON.stringify({ event, data, id }), id, callback };
      if (ws?.readyState === window.WebSocket.OPEN) send(entry);
      else outbox.push(entry);
    },
    on: (event, fn) => listeners.set(event, [...(listeners.get(event) ?? []), fn]),
    off: (event, fn) => listeners.set(event, (listeners.get(event) ?? []).filter((listener) => listener !== fn)),
    removeAllListeners: (event) => listeners.delete(event),
    disconnect() {
      closed = true;
      clearTimeout(retryTimer);
      clearTimeout(staleTimer);
      outbox.length = 0;
      acks.clear();
      ws?.close();
    },
  };
};
