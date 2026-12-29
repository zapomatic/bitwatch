import "@fontsource/roboto-mono/300.css";
import "@fontsource/roboto-mono/400.css";
import "@fontsource/roboto-mono/500.css";
import "@fontsource/roboto-mono/700.css";
import { styled } from "@mui/material/styles";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import Addresses from "./Addresses/index.js";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import CssBaseline from "@mui/material/CssBaseline";
import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import MuiAppBar from "@mui/material/AppBar";
import Paper from "@mui/material/Paper";
import React, { useCallback, useEffect, useState } from "react";
import {
  Settings as SettingsIcon,
  List as WatchListIcon,
  Extension as IntegrationIcon,
} from "./components/icons.js";
import socketIO from "./io.js";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import Integrations from "./Integrations";
import Configuration from "./Configuration";
import { usePath } from "./utils/usePath.js";
import Tooltip from "@mui/material/Tooltip";
import { defaultMonitorSettings } from "./config";

const AppBar = styled(MuiAppBar)(({ theme }) => ({
  zIndex: theme.zIndex.drawer + 1,
  backgroundColor: "#2a1b50",
  backgroundImage: "none",
  borderBottom: "1px solid rgba(77, 244, 255, 0.3)",
  backdropFilter: "blur(5px)",
}));

const darkTheme = createTheme({
  palette: {
    mode: "dark",
    primary: {
      main: "#ff61d8",
    },
    secondary: {
      main: "#4df4ff",
    },
    success: {
      main: "#7bffa0",
    },
    error: {
      main: "#ff5757",
    },
    warning: {
      main: "#ff9b3d",
    },
    background: {
      default: "#1a1040",
      paper: "#2a1b50",
    },
  },
  components: {
    MuiAppBar: {
      styleOverrides: {
        root: {
          backgroundColor: "#2a1b50",
          backgroundImage: "none",
          borderBottom: "1px solid rgba(77, 244, 255, 0.3)",
          backdropFilter: "blur(5px)",
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundColor: "#2a1b50",
          backgroundImage: "none",
          border: "none",
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          fontFamily: '"Roboto Mono", monospace',
        },
      },
    },
    MuiTypography: {
      styleOverrides: {
        root: {
          fontFamily: '"Roboto Mono", monospace',
        },
      },
    },
  },
  typography: {
    fontFamily: '"Roboto Mono", monospace',
  },
});

const PAGES = {
  "/": Addresses,
  "/integrations": Integrations,
  "/config": Configuration,
};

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

function StatusIndicator({ label, state }) {
  const color = getStatusColor(state);
  const isBackoff = state === "BACKOFF";

  return (
    <Box
      role="status"
      aria-label={`${label} status: ${state}`}
      tabIndex={0}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        whiteSpace: "nowrap",
      }}
    >
      <Tooltip title={state} arrow>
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
                boxShadow: `0 0 0 0 ${color}80`,
              },
              "70%": {
                boxShadow: `0 0 0 6px ${color}00`,
              },
              "100%": {
                boxShadow: `0 0 0 0 ${color}00`,
              },
            },
          }}
        />
      </Tooltip>
      <Typography
        variant="body2"
        sx={{
          color: "text.secondary",
          fontSize: { xs: "0.75rem", sm: "0.875rem" },
        }}
        data-testid={`${label.toLowerCase().replace(/\s+/g, "-")}-status`}
      >
        {label}: {state}
      </Typography>
    </Box>
  );
}

function AppContent() {
  const [version, setVersion] = useState("");
  const [websocketState, setWebsocketState] = useState("DISCONNECTED");
  const [apiState, setApiState] = useState("UNKNOWN");
  const [serverState, setServerState] = useState("DISCONNECTED");
  const [queueLength, setQueueLength] = useState(0);
  const [path, navigate] = usePath();
  // Addresses typed by hand match regardless of case
  const Page = PAGES[path.toLowerCase()];

  const onSocketConnect = useCallback(() => {
    socketIO.emit(
      "client",
      {},
      (response) => {
        if (!response || response.error) return;
        const { version, websocketState, apiState, queueLength, monitor } =
          response;
        setVersion(version);
        setWebsocketState(websocketState);
        setApiState(apiState);
        setServerState("CONNECTED");
        if (queueLength !== undefined) {
          setQueueLength(queueLength);
        }
        if (monitor) {
          Object.assign(defaultMonitorSettings, monitor);
        }
      }
    );
  }, []);

  useEffect(() => {
    socketIO.on("reload", () => {
      console.log("reload sent from backend");
      window.location = "/";
    });
    socketIO.on("info", function (response) {
      console.log(`socket:info`, response);
      setVersion(response.version);
    });
    socketIO.on("connect", onSocketConnect);
    socketIO.on("disconnect", () => {
      setServerState("DISCONNECTED");
    });
    socketIO.on("updateState", (state) => {
      // console.log("Received state update:", state);
      if (state.websocketState) {
        // console.log("Updating WebSocket state to:", state.websocketState);
        setWebsocketState(state.websocketState);
      }
      if (state.apiState) {
        // console.log("Updating API state to:", state.apiState);
        setApiState(state.apiState);
      }
      if (state.queueLength !== undefined) {
        // console.log("Updating queue length to:", state.queueLength);
        setQueueLength(state.queueLength);
      }
      if (state.monitor) {
        // console.log("Updating monitor settings to:", state.monitor);
        Object.assign(defaultMonitorSettings, state.monitor);
      }
    });

    return () => {
      socketIO.removeAllListeners("info");
      socketIO.removeAllListeners("connect");
      socketIO.removeAllListeners("disconnect");
      socketIO.removeAllListeners("reload");
      socketIO.removeAllListeners("updateState");
    };
  }, [onSocketConnect]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <CssBaseline />
      <AppBar position="absolute">
        <Toolbar sx={{ pr: "24px", minHeight: "48px !important" }}>
          <img
            src="/bitwatch-512-transparent.png"
            alt=""
            width="32"
            height="32"
          />
          <Typography
            component="h1"
            variant="h6"
            color="inherit"
            noWrap
            sx={{
              flexGrow: 1,
            }}
          >
            <Link
              component="a"
              href="/"
              color="inherit"
              underline="none"
              aria-label={`Bitwatch ${version}`}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return;
                }
                event.preventDefault();
                navigate("/");
              }}
              sx={{
                "&:hover": {
                  textShadow: "0 0 8px var(--theme-glow-secondary)",
                },
              }}
            >
              Bitwatch {version}
            </Link>
          </Typography>
          <Box
            component="nav"
            aria-label="Primary"
            sx={{ display: "flex", gap: 1, alignItems: "center" }}
          >
            <IconButton
              color="inherit"
              onClick={() => navigate("/")}
              className="header-nav-icon"
              size="small"
              aria-label="Watch List"
              aria-current={path.toLowerCase() === "/" ? "page" : undefined}
              title="Watch List"
              data-testid="watch-list-button"
            >
              <WatchListIcon />
            </IconButton>
            <IconButton
              color="inherit"
              onClick={() => navigate("/integrations")}
              className="header-nav-icon"
              size="small"
              aria-label="Integrations"
              aria-current={
                path.toLowerCase() === "/integrations" ? "page" : undefined
              }
              title="Integrations"
              data-testid="integrations-button"
            >
              <IntegrationIcon />
            </IconButton>
            <IconButton
              color="inherit"
              onClick={() => navigate("/config")}
              className="header-nav-icon"
              size="small"
              aria-label="Settings"
              aria-current={
                path.toLowerCase() === "/config" ? "page" : undefined
              }
              title="Settings"
              data-testid="settings-button"
            >
              <SettingsIcon />
            </IconButton>
          </Box>
        </Toolbar>
      </AppBar>
      <Box
        component="main"
        sx={{
          backgroundColor: (theme) =>
            theme.palette.mode === "light"
              ? theme.palette.grey[100]
              : "var(--theme-background)",
          flexGrow: 1,
          height: "100vh",
          overflow: "auto",
          pt: 5,
          pb: { xs: 14, sm: 12, md: 7 },
        }}
      >
        <Container maxWidth="lg" sx={{ mt: 2, mb: 2, px: { xs: 2, sm: 3 } }}>
          <Grid container spacing={3} justifyContent="center">
            <Grid item xs={12} sx={{ maxWidth: "1200px", width: "100%" }}>
              <Paper
                sx={{
                  p: 0,
                  display: "flex",
                  flexDirection: "column",
                  background: "transparent",
                  boxShadow: "none",
                }}
              >
                {Page && <Page />}
              </Paper>
            </Grid>
          </Grid>
        </Container>
      </Box>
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
          <Box
            role="status"
            aria-label={`API Status: ${apiState}, Queue (${queueLength})`}
            tabIndex={0}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              whiteSpace: "nowrap",
            }}
          >
            <Tooltip
              title={`API Status: ${apiState}, Queue (${queueLength})`}
              arrow
            >
              <Box
                sx={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "50%",
                  backgroundColor: getStatusColor(apiState),
                  animation:
                    apiState === "BACKOFF" ? "pulse 1.5s infinite" : "none",
                  "@media (prefers-reduced-motion: reduce)": {
                    animation: "none",
                  },
                  "@keyframes pulse": {
                    "0%": {
                      boxShadow: `0 0 0 0 ${getStatusColor(apiState)}80`,
                    },
                    "70%": {
                      boxShadow: `0 0 0 6px ${getStatusColor(apiState)}00`,
                    },
                    "100%": {
                      boxShadow: `0 0 0 0 ${getStatusColor(apiState)}00`,
                    },
                  },
                }}
                aria-hidden="true"
              />
            </Tooltip>
            API: {apiState} {queueLength > 0 && `(${queueLength})`}
          </Box>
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
    </Box>
  );
}

function App() {
  return (
    <ThemeProvider theme={darkTheme}>
      <CssBaseline />
      <div className="App">
        <AppContent />
      </div>
    </ThemeProvider>
  );
}

export default App;
