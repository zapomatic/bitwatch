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
import Tooltip from "@mui/material/Tooltip";
import React, { useEffect, useRef, useState } from "react";
import {
  Settings as SettingsIcon,
  List as WatchListIcon,
  Extension as IntegrationIcon,
} from "./components/icons.js";
import Button from "@mui/material/Button";
import Toolbar from "@mui/material/Toolbar";
import Title from "./Title.js";
import Typography from "@mui/material/Typography";
import Integrations from "./Integrations";
import Configuration from "./Configuration";
import { usePath } from "./utils/usePath.js";
import StatusFooter from "./components/StatusFooter.js";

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
  "/": { title: "Watch List", Page: Addresses },
  "/integrations": { title: "Integrations", Page: Integrations },
  "/config": { title: "Configuration", Page: Configuration },
};

function NotFound({ path, onHome }) {
  return (
    <Box className="crystal-panel" sx={{ p: 3, textAlign: "center" }}>
      <Title>Page not found</Title>
      <Typography sx={{ mb: 2 }}>
        Nothing is at <code>{path}</code>. Check the address, or go back to the
        Watch List.
      </Typography>
      <Button className="crystal-button" variant="contained" onClick={onHome}>
        Go to Watch List
      </Button>
    </Box>
  );
}

function AppContent() {
  const [version, setVersion] = useState("");
  const [path, navigate] = usePath();
  // Addresses typed by hand match regardless of case
  const { title = "Page not found", Page } = PAGES[path.toLowerCase()] ?? {};
  const mainRef = useRef(null);

  useEffect(() => {
    document.title = `${title} — Bitwatch`;
  }, [title]);

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        // Follows mobile browser toolbars where supported
        "@supports (height: 100dvh)": { height: "100dvh" },
        overflow: "hidden",
      }}
    >
      <AppBar position="static" sx={{ flexShrink: 0 }}>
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
            <Tooltip title="Watch List">
              <IconButton
                color="inherit"
                onClick={() => navigate("/")}
                className="header-nav-icon"
                size="small"
                aria-label="Watch List"
                aria-current={path.toLowerCase() === "/" ? "page" : undefined}
                data-testid="watch-list-button"
              >
                <WatchListIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="Integrations">
              <IconButton
                color="inherit"
                onClick={() => navigate("/integrations")}
                className="header-nav-icon"
                size="small"
                aria-label="Integrations"
                aria-current={
                  path.toLowerCase() === "/integrations" ? "page" : undefined
                }
                data-testid="integrations-button"
              >
                <IntegrationIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="Settings">
              <IconButton
                color="inherit"
                onClick={() => navigate("/config")}
                className="header-nav-icon"
                size="small"
                aria-label="Settings"
                aria-current={
                  path.toLowerCase() === "/config" ? "page" : undefined
                }
                data-testid="settings-button"
              >
                <SettingsIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Toolbar>
      </AppBar>
      <Box
        component="main"
        ref={mainRef}
        tabIndex={-1}
        sx={{
          "&:focus": { outline: "none" },
          backgroundColor: (theme) =>
            theme.palette.mode === "light"
              ? theme.palette.grey[100]
              : "var(--theme-background)",
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          // Keeps the ring of a focused control clear of the edges too
          scrollPaddingBlock: "8px",
          pt: 2,
          pb: 2,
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
                {Page ? (
                  <Page />
                ) : (
                  <NotFound
                    path={path}
                    onHome={() => {
                      navigate("/");
                      // The button unmounts here, so move focus to <main>
                      mainRef.current?.focus();
                    }}
                  />
                )}
              </Paper>
            </Grid>
          </Grid>
        </Container>
      </Box>
      <StatusFooter onVersion={setVersion} />
    </Box>
  );
}

function App() {
  return (
    <ThemeProvider theme={darkTheme}>
      <CssBaseline enableColorScheme />
      <div className="App">
        <AppContent />
      </div>
    </ThemeProvider>
  );
}

export default App;
