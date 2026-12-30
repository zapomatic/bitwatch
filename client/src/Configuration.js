import socketIO from "./io";
import { loadSettings } from "./utils/loadSettings.js";
import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Title from "./Title";
import "./theme.css";
import { FormControlLabel, Switch } from "@mui/material";
import CrystalNotification from "./components/CrystalNotification";
import SubmitForm from "./components/SubmitForm";
import { Box } from "@mui/material";
import MonitorSettings from "./components/MonitorSettings";

import {
  DEFAULT_CONFIG,
  PRIVATE_CONFIG,
  defaultMonitorSettings,
} from "./config";

const Configs = {
  api: {
    label: "API Endpoint",
    help: "Most users should use https://mempool.space (default) or http://10.21.21.26:3006 (umbrel)",
    default: DEFAULT_CONFIG.api,
  },
  mempoolUI: {
    label: "Mempool UI",
    help: "Where Watch List address links open. Leave blank to use the API Endpoint (on Umbrel, this hostname on port 3006).",
    default: DEFAULT_CONFIG.mempoolUI,
  },
  apiParallelLimit: {
    label: "API Parallel Requests",
    help: "If you are using your own local mempool instance, you can increase this number to speed up address monitoring. If you are only watching a few addresses, you can also increase this when using public mempool.space API, but with a lot of addresses, you will hit rate limits and it will slow things down more.",
    default: DEFAULT_CONFIG.apiParallelLimit,
  },
  apiDelay: {
    label: "API Delay Between Requests (ms)",
    help: "Delay between API requests to avoid rate limiting. Balances will be checked in a batch using the parallel limit and have this delay between queries. We will additionally backoff and retry if we get limited.",
    default: DEFAULT_CONFIG.apiDelay,
  },
  debugLogging: {
    label: "Enable Debug Logging",
    help: "Show detailed logs in the server console. These include your addresses and balances, so check them before sharing.",
    default: DEFAULT_CONFIG.debugLogging,
  },
  monitor: {
    label: "Default Monitor Settings",
    help: "Default monitoring settings for new addresses, extended keys, and descriptors",
  },
};

// @mui/utils is not a declared client dependency, so write the usual clip styles
const visuallyHidden = {
  border: 0,
  clip: "rect(0 0 0 0)",
  height: "1px",
  margin: "-1px",
  overflow: "hidden",
  padding: 0,
  position: "absolute",
  whiteSpace: "nowrap",
  width: "1px",
};

function Config() {
  const [loaded, setLoaded] = useState(false);
  // count changes on every preset click so the same message is announced again
  const [presetStatus, setPresetStatus] = useState({ message: "", count: 0 });
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [saving, setSaving] = useState(false);
  const [updateAllAddresses, setUpdateAllAddresses] = useState(false);
  const [notification, setNotification] = useState({
    open: false,
    message: "",
    severity: "info",
  });

  useEffect(() => {
    return loadSettings("getConfig", (response) => {
      if (!response || response.error) {
        setNotification({
          open: true,
          message: `Could not load configuration${response?.error ? `: ${response.error}` : ""}`,
          severity: "error",
        });
        return;
      }
      const mergedConfig = { ...DEFAULT_CONFIG, ...response };
      setConfig(mergedConfig);
      setLoaded(true);
      setNotification((previous) => ({ ...previous, open: false }));
    });
  }, []);

  const applyPreset = (preset, message) => {
    setConfig((previous) => ({ ...previous, ...preset }));
    setPresetStatus((previous) => ({
      message,
      count: previous.count + 1,
    }));
  };

  const handleCloseNotification = () => {
    setNotification((prev) => ({ ...prev, open: false }));
  };

  const handleSave = () => {
    if (!loaded || saving) return;
    setSaving(true);
    socketIO.emit(
      "saveConfig",
      {
        api: config.api,
        mempoolUI: config.mempoolUI,
        apiDelay: config.apiDelay,
        apiParallelLimit: config.apiParallelLimit,
        debugLogging: config.debugLogging,
        monitor: { ...defaultMonitorSettings, ...config.monitor },
        updateAllAddresses,
      },
      (response) => {
        setSaving(false);
        if (response.error) {
          return setNotification({
            open: true,
            message: response.error,
            severity: "error",
          });
        }
        setNotification({
          open: true,
          message: updateAllAddresses
            ? "Configuration saved successfully and all addresses updated"
            : "Configuration saved successfully",
          severity: "success",
        });
        setUpdateAllAddresses(false); // Reset after save
      }
    );
  };

  const renderConfigField = (key) => {
    if (key === "debugLogging") {
      return (
        <div
          className="data-item"
          style={{
            display: "flex",
            alignItems: "flex-start",
            flexDirection: "column",
          }}
        >
          <FormControlLabel
            control={
              <Switch
                checked={config[key] ?? Configs[key].default}
                onChange={(e) =>
                  setConfig({ ...config, [key]: e.target.checked })
                }
                inputProps={{
                  "aria-describedby": `${key}-help`,
                  "data-testid": `config-${key}`,
                }}
              />
            }
            label={Configs[key].label}
          />
          {Configs[key].help && (
            <Typography
              id={`${key}-help`}
              variant="caption"
              sx={{
                color: "var(--theme-accent)",
                marginTop: "0.25rem",
                display: "block",
                fontSize: "0.75rem",
              }}
            >
              {typeof Configs[key].help === "function"
                ? Configs[key].help(config[key] ?? Configs[key].default)
                : Configs[key].help}
            </Typography>
          )}
        </div>
      );
    } else if (key === "monitor") {
      return (
        <div className="data-item">
          <Typography
            component="h3"
            id="default-monitor-heading"
            className="crystal-label"
            sx={{ fontSize: "0.9rem", letterSpacing: "0.05em" }}
          >
            {Configs[key].label}
          </Typography>
          <Box
            role="group"
            aria-labelledby="default-monitor-heading"
            aria-describedby={`${key}-help`}
            sx={{ mt: 2 }}
          >
            <MonitorSettings
              value={{ ...defaultMonitorSettings, ...config.monitor }}
              onChange={(newMonitor) =>
                setConfig({
                  ...config,
                  monitor: newMonitor,
                })
              }
              title=""
            />
          </Box>
          <Box sx={{ mt: 2 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={updateAllAddresses}
                  onChange={(e) => setUpdateAllAddresses(e.target.checked)}
                  inputProps={{
                    "data-testid": "config-update-all-addresses",
                  }}
                />
              }
              label="Update all saved addresses with these monitor settings"
            />
          </Box>
          {Configs[key].help && (
            <Typography
              id={`${key}-help`}
              variant="caption"
              sx={{
                color: "var(--theme-accent)",
                marginTop: "0.25rem",
                display: "block",
                fontSize: "0.75rem",
              }}
            >
              {Configs[key].help}
            </Typography>
          )}
        </div>
      );
    }

    return (
      <div className="data-item">
        <Typography component="label" htmlFor={key} className="crystal-label">
          {Configs[key].label}
        </Typography>
        <input
          id={key}
          className="crystal-input"
          value={config[key] ?? Configs[key].default}
          onChange={(e) => setConfig({ ...config, [key]: e.target.value })}
          style={{ width: "100%" }}
          aria-label={Configs[key].label}
          aria-describedby={`${key}-help`}
          data-testid={`config-${key}`}
        />
        {Configs[key].help && (
          <Typography
            id={`${key}-help`}
            variant="caption"
            sx={{
              color: "var(--theme-accent)",
              marginTop: "0.25rem",
              display: "block",
              fontSize: "0.75rem",
            }}
          >
            {typeof Configs[key].help === "function"
              ? Configs[key].help(config[key] ?? Configs[key].default)
              : Configs[key].help}
          </Typography>
        )}
      </div>
    );
  };

  return (
    <SubmitForm onSubmit={handleSave}>
      <div className="crystal-panel">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            marginBottom: "2rem",
          }}
        >
          <Title sx={{ mb: 0 }}>Configuration</Title>
          <div className="crystal-toggle-group">
            <Button
              className="crystal-button"
              onClick={() =>
                applyPreset(
                  PRIVATE_CONFIG,
                  "Local node preset loaded. Save Configuration to apply."
                )
              }
              sx={{
                background: "var(--theme-surface)",
                color: "var(--theme-text)",
                "&:hover": {
                  background: "rgba(77, 244, 255, 0.1)",
                  boxShadow: "0 0 10px var(--theme-glow-secondary)",
                },
              }}
              aria-label="Use Local Node"
              data-testid="use-local-node"
            >
              Use Local Node
            </Button>
            <Button
              className="crystal-button"
              onClick={() =>
                applyPreset(
                  DEFAULT_CONFIG,
                  "Public API preset loaded. Save Configuration to apply."
                )
              }
              sx={{
                background: "var(--theme-surface)",
                color: "var(--theme-text)",
                "&:hover": {
                  background: "rgba(77, 244, 255, 0.1)",
                  boxShadow: "0 0 10px var(--theme-glow-secondary)",
                },
              }}
              aria-label="Use Public API"
              data-testid="use-public-api"
            >
              Use Public API
            </Button>
          </div>
        </div>
        <div className="crystal-panel-content">
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                md: "repeat(2, 1fr)",
              },
              gap: 3,
            }}
          >
            {Object.keys(Configs).map((key) => (
              <Box key={key}>{renderConfigField(key)}</Box>
            ))}
          </Box>
          <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
            <Button
              className="crystal-button crystal-button-primary"
              type="submit"
              disabled={!loaded || saving}
              aria-label="Save Configuration"
              data-testid="save-configuration"
            >
              Save Configuration
            </Button>
          </Box>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        data-testid="config-preset-status"
        style={visuallyHidden}
      >
        <span key={presetStatus.count}>{presetStatus.message}</span>
      </div>

      <CrystalNotification
        open={notification.open}
        onClose={handleCloseNotification}
        message={notification.message}
        severity={notification.severity}
        testId="config-notification"
      />
    </SubmitForm>
  );
}

export default Config;
