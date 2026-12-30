import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import React, { useEffect, useState } from "react";
import Typography from "@mui/material/Typography";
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
  const color = getStatusColor(state);
  const isBackoff = state === "BACKOFF";

  return (
    <Box
      role="status"
      aria-label={ariaLabel}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        whiteSpace: "nowrap",
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          backgroundColor: color,
          animation: isBackoff ? "pulse 1.5s infinite" : "none",
          "@media (prefers-reduced-motion: reduce)": {
            animation: "none",
          },
          "@keyframes pulse": {
            "0%": {
              // color-mix: a "${color}80" hex suffix is invalid for var() colors
              boxShadow: `0 0 0 0 color-mix(in srgb, ${color} 50%, transparent)`,
            },
            "70%": {
              boxShadow: "0 0 0 6px transparent",
            },
            "100%": {
              boxShadow: "0 0 0 0 transparent",
            },
          },
        }}
      />
      <Typography
        variant="body2"
        sx={{
          color: "text.secondary",
          fontSize: { xs: "0.75rem", sm: "0.875rem" },
        }}
        data-testid={`${label.toLowerCase().replace(/\s+/g, "-")}-status`}
      >
        {text}
      </Typography>
    </Box>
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
    <Box
      component="footer"
      sx={{
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: "var(--theme-surface)",
        borderTop: "1px solid rgba(77, 244, 255, 0.3)",
        backdropFilter: "blur(5px)",
        zIndex: 1000,
        py: 1,
        px: 2,
        display: "flex",
        flexWrap: { xs: "wrap", md: "nowrap" },
        gap: { xs: 0.5, md: 0 },
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: { xs: "wrap", md: "nowrap" },
          alignItems: "center",
          gap: { xs: 1, sm: 2, md: 1, lg: 2 },
          width: { xs: "100%", md: "auto" },
        }}
      >
        <StatusIndicator label="Bitwatch Socket" state={serverState} />
        <StatusIndicator label="Mempool Socket" state={websocketState} />
        <StatusIndicator
          label="API"
          state={apiState}
          text={`API: ${apiState}${queueLength > 0 ? ` (${queueLength})` : ""}`}
          ariaLabel={`API Status: ${apiState}, Queue (${queueLength})`}
        />
      </Box>
      <Typography
        variant="caption"
        sx={{
          color: "var(--theme-accent)",
          opacity: 0.7,
        }}
      >
        Made with ❤️ and 🤖 by{" "}
        <Link
          color="inherit"
          target="zap"
          href="https://zapomatic.github.io/"
        >
          Zap-O-Matic
        </Link>
      </Typography>
    </Box>
  );
}
