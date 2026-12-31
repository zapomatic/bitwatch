import socketIO from "./io";
import { loadSettings } from "./utils/loadSettings.js";
import { useEffect, useState } from "react";
import Title from "./Title";
import "./theme.css";
import CrystalNotification from "./components/CrystalNotification";
import SubmitForm from "./components/SubmitForm";
import MonitorSettings from "./components/MonitorSettings";
import Switch from "./components/ui/Switch.js";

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

  // The id is what each field's aria-describedby points at
  const renderHelp = (key) => (
    <p
      id={`${key}-help`}
      className="crystal-caption"
      style={{ color: "var(--theme-accent)", marginTop: "0.25rem" }}
    >
      {Configs[key].help}
    </p>
  );

  const renderConfigField = (key) => {
    if (key === "debugLogging") {
      return (
        <div className="data-item">
          <Switch
            label={Configs[key].label}
            checked={config[key] ?? Configs[key].default}
            onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
            aria-describedby={`${key}-help`}
            data-testid={`config-${key}`}
          />
          {renderHelp(key)}
        </div>
      );
    } else if (key === "monitor") {
      return (
        <div className="data-item">
          <h3
            id="default-monitor-heading"
            className="crystal-label"
            style={{ fontWeight: 400 }}
          >
            {Configs[key].label}
          </h3>
          <div
            role="group"
            aria-labelledby="default-monitor-heading"
            aria-describedby={`${key}-help`}
            style={{ marginTop: 8 }}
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
          </div>
          <div style={{ marginTop: 16 }}>
            <Switch
              label="Update all saved addresses with these monitor settings"
              checked={updateAllAddresses}
              onChange={(e) => setUpdateAllAddresses(e.target.checked)}
              data-testid="config-update-all-addresses"
            />
          </div>
          {renderHelp(key)}
        </div>
      );
    }

    return (
      <div className="data-item">
        <label htmlFor={key} className="crystal-label">
          {Configs[key].label}
        </label>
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
        {renderHelp(key)}
      </div>
    );
  };

  return (
    <SubmitForm onSubmit={handleSave}>
      <div className="crystal-panel">
        <div className="page-header">
          <Title>Configuration</Title>
          <div className="crystal-toggle-group">
            <button
              type="button"
              className="crystal-button"
              onClick={() =>
                applyPreset(
                  PRIVATE_CONFIG,
                  "Local node preset loaded. Save Configuration to apply."
                )
              }
              aria-label="Use Local Node"
              data-testid="use-local-node"
            >
              Use Local Node
            </button>
            <button
              type="button"
              className="crystal-button"
              onClick={() =>
                applyPreset(
                  DEFAULT_CONFIG,
                  "Public API preset loaded. Save Configuration to apply."
                )
              }
              aria-label="Use Public API"
              data-testid="use-public-api"
            >
              Use Public API
            </button>
          </div>
        </div>
        <div className="crystal-panel-content">
          <div className="crystal-columns" style={{ gap: 24 }}>
            {Object.keys(Configs).map((key) => (
              <div key={key}>{renderConfigField(key)}</div>
            ))}
          </div>
          <div className="crystal-flex-right" style={{ marginTop: 24 }}>
            <button
              className="crystal-button crystal-button-primary"
              type="submit"
              disabled={!loaded || saving}
              aria-label="Save Configuration"
              data-testid="save-configuration"
            >
              Save Configuration
            </button>
          </div>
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
