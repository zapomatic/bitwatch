import React, { useEffect, useState } from "react";
import { defaultMonitorSettings } from "../config";
import socketIO from "../io.js";

const getStatusColor = (state) => {
  switch (state) {
    case "CONNECTED":
    case "GOOD":
      return "var(--theme-success)";
    case "BACKOFF":
      return "var(--theme-warning)";
    case "ERROR":
    case "FAILED":
    case "DISCONNECTED":
      return "var(--theme-danger)";
    default:
      return "var(--theme-text)";
  }
};

function StatusIndicator({
  label,
  state,
  text = `${label}: ${state}`,
  ariaLabel = `${label} status: ${state}`,
}) {
  return (
    <div role="status" aria-label={ariaLabel} className="status-indicator">
      <span
        aria-hidden="true"
        className={`status-dot ${
          state === "BACKOFF" ? "status-dot-pulse" : ""
        }`.trim()}
        style={{ color: getStatusColor(state) }}
      />
      <span data-testid={`${label.toLowerCase().replace(/\s+/g, "-")}-status`}>
        {text}
      </span>
    </div>
  );
}

// Holds the connection state itself, so that the frequent status updates redraw
// only the footer and not the open page.
export default function StatusFooter({ onVersion }) {
  const [websocketState, setWebsocketState] = useState("DISCONNECTED");
  const [apiState, setApiState] = useState("UNKNOWN");
  const [serverState, setServerState] = useState("DISCONNECTED");
  const [queueLength, setQueueLength] = useState(0);

  useEffect(() => {
    const onUpdateState = (state) => {
      if (state.websocketState) setWebsocketState(state.websocketState);
      if (state.apiState) setApiState(state.apiState);
      if (state.queueLength !== undefined) setQueueLength(state.queueLength);
      if (state.monitor) Object.assign(defaultMonitorSettings, state.monitor);
    };
    const onConnect = () => {
      socketIO.emit("client", {}, (state) => {
        if (!state || state.error) return;
        onVersion(state.version);
        setServerState("CONNECTED");
        onUpdateState(state);
      });
    };
    const onDisconnect = () => {
      setServerState("DISCONNECTED");
      // Clear values from the lost connection so the footer does not show them as current
      setWebsocketState("DISCONNECTED");
      setApiState("UNKNOWN");
      setQueueLength(0);
    };
    socketIO.on("connect", onConnect);
    socketIO.on("disconnect", onDisconnect);
    socketIO.on("updateState", onUpdateState);
    // The socket can open before this effect runs, and "connect" fires only once
    if (socketIO.connected) onConnect();

    return () => {
      socketIO.off("connect", onConnect);
      socketIO.off("disconnect", onDisconnect);
      socketIO.off("updateState", onUpdateState);
    };
  }, [onVersion]);

  return (
    <footer className="app-footer">
      <div className="status-list">
        <StatusIndicator label="Bitwatch Socket" state={serverState} />
        <StatusIndicator label="Mempool Socket" state={websocketState} />
        <StatusIndicator
          label="API"
          state={apiState}
          text={`API: ${apiState}${queueLength > 0 ? ` (${queueLength})` : ""}`}
          ariaLabel={`API Status: ${apiState}, Queue (${queueLength})`}
        />
      </div>
      <span className="app-credit">
        Made with ❤️ and 🤖 by{" "}
        <a
          target="_blank"
          rel="noopener noreferrer"
          href="https://zapomatic.github.io/"
        >
          Zap-O-Matic
        </a>
      </span>
    </footer>
  );
}
