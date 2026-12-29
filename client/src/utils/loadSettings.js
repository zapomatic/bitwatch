import socketIO from "../io.js";

// The socket queues requests made before connect. Keep only one load pending
// so the initial connect does not send a second request.
export function loadSettings(event, onResponse) {
  let active = true;
  let pending = false;

  const load = () => {
    if (pending) return;
    pending = true;
    socketIO.emit(event, {}, (response) => {
      if (!active) return;

      pending = false;
      if (response && !response.error) socketIO.off("connect", load);
      onResponse(response);
    });
  };

  socketIO.on("connect", load);
  load();

  return () => {
    active = false;
    socketIO.off("connect", load);
  };
}
