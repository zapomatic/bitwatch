const STALE_MS = 45000;
const INITIAL_DELAY_MS = 1000;
const MAX_DELAY_MS = 5000;
const CONNECTION_LOST = "Connection lost. Please try again.";

// Settle every callback even if one throws, so the rest still clear their busy state.
const settle = (callbacks) => {
  for (const callback of callbacks) {
    try {
      callback({ error: CONNECTION_LOST });
    } catch (error) {
      console.error(error);
    }
  }
};

export const createSocket = (url) => {
  const listeners = new Map();
  const acks = new Map();
  const outbox = [];
  let ws;
  let drop;
  let retryTimer;
  let staleTimer;
  let closed = false;
  // Only the first connection attempt buffers requests. Later ones would replay
  // changes the user was told nothing about, or had cancelled.
  let initialConnecting = true;
  let nextId = 0;
  let delay = INITIAL_DELAY_MS;

  const isOpen = () => ws?.readyState === window.WebSocket.OPEN;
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
      initialConnecting = false;
      clearTimeout(staleTimer);
      // Sent requests may have already changed server state, so they are not
      // replayed. Their callbacks, and those of requests never sent, get an
      // error instead of never running.
      const lost = [...acks.values(), ...outbox.splice(0).map((entry) => entry.callback)].filter(Boolean);
      acks.clear();
      if (!closed) {
        retryTimer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_DELAY_MS);
      }
      // Last, so that a callback that emits again fails at once
      settle(lost);
      if (opened) fire("disconnect");
    };
    // Waiting for the close handshake would delay recovery on a dead link, and
    // its late close must not disturb a later connection.
    drop = () => {
      socket.close();
      finish();
    };
    const touch = () => {
      clearTimeout(staleTimer);
      staleTimer = setTimeout(drop, STALE_MS);
    };

    socket.onopen = () => {
      if (ws !== socket || closed) return;
      opened = true;
      initialConnecting = false;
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
    get connected() {
      return isOpen();
    },
    emit(event, data, callback) {
      if (!initialConnecting && !isOpen()) {
        if (callback) settle([callback]);
        return;
      }
      const id = callback ? nextId++ : undefined;
      const entry = { message: JSON.stringify({ event, data, id }), id, callback };
      if (isOpen()) send(entry);
      else outbox.push(entry);
    },
    on: (event, fn) => listeners.set(event, [...(listeners.get(event) ?? []), fn]),
    off: (event, fn) => listeners.set(event, (listeners.get(event) ?? []).filter((listener) => listener !== fn)),
    removeAllListeners: (event) => listeners.delete(event),
    // Reopens after disconnect(). Calls the connect function above, not itself.
    connect() {
      if (!closed) return;
      closed = false;
      delay = INITIAL_DELAY_MS;
      connect();
    },
    disconnect() {
      closed = true;
      clearTimeout(retryTimer);
      clearTimeout(staleTimer);
      // Also settles what is pending: nothing will reply after close, and callers
      // (and their disabled buttons) would wait forever.
      drop();
    },
  };
};
