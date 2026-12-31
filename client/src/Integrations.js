import React, { useCallback, useEffect, useRef, useState } from "react";
import Title from "./Title";
import socketIO from "./io";
import { loadSettings } from "./utils/loadSettings.js";
import CrystalNotification from "./components/CrystalNotification";
import SubmitForm from "./components/SubmitForm";
import Switch from "./components/ui/Switch.js";
import "./theme.css";

function Integrations() {
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState({});
  const [saving, setSaving] = useState(false);
  const [notification, setNotification] = useState({
    open: false,
    message: "",
    severity: "info",
  });

  const tokenRef = useRef(null);
  const chatIdRef = useRef(null);

  useEffect(() => {
    return loadSettings("getIntegrations", (response) => {
      if (!response || response.error) {
        setNotification({
          open: true,
          message: `Could not load integrations${response?.error ? `: ${response.error}` : ""}`,
          severity: "error",
        });
        return;
      }
      setConfig(response);
      setLoaded(true);
      setNotification((previous) => ({ ...previous, open: false }));
    });
  }, []);

  const handleCloseNotification = () => {
    setNotification((prev) => ({ ...prev, open: false }));
  };

  // The server never sends the token back. An undefined token keeps the saved
  // one, and an empty string (the Clear button) removes it.
  const token = config.telegram?.token;
  const showSavedToken = token === undefined && !!config.telegram?.hasToken;

  // Stays up while a replacement is typed, and goes once Clear has been used
  const hasSavedToken = !!config.telegram?.hasToken && token !== "";
  const linkTarget = config.telegram?.linkTarget || "api";

  const saveConfig = useCallback(() => {
    if (!loaded || saving) return;
    setSaving(true);
    socketIO.emit("saveIntegrations", config, (response) => {
      setSaving(false);
      if (!response) {
        console.error("No response received from saveIntegrations");
        return;
      }
      setNotification({
        open: true,
        message: response.success
          ? response.warning || "Integrations saved successfully!"
          : response.error || "Failed to save integrations.",
        severity: !response.success
          ? "error"
          : response.warning
          ? "warning"
          : "success",
      });

      // The server stores the token even when Telegram then fails to start.
      // Keep what was typed on failure so it can be corrected or re-sent.
      // A lost connection does not say what is stored, so keep what we knew.
      setConfig((prev) => ({
        ...prev,
        telegram: {
          ...prev.telegram,
          hasToken: response.hasToken ?? prev.telegram?.hasToken,
          token:
            response.success && prev.telegram?.token === token
              ? undefined
              : prev.telegram?.token,
        },
      }));
    });
  }, [config, loaded, saving, token]);

  const handleChange = (section, field, value) => {
    setConfig((prev) => ({
      ...prev,
      [section]: {
        ...(prev[section] || {}),
        [field]: value,
      },
    }));
  };

  // Clear disables its own button, so hand focus to the emptied field
  const clearField = (field, inputRef) => {
    handleChange("telegram", field, "");
    inputRef.current.focus();
  };

  return (
    <SubmitForm onSubmit={saveConfig}>
      <div className="crystal-panel">
        <Title>Integrations</Title>

        <div className="crystal-panel-content">
          <div className="data-item">
            <h3 className="crystal-heading">Telegram</h3>

            <div
              style={{ display: "flex", flexDirection: "column", gap: "16px" }}
            >
              <ol
                style={{ paddingLeft: 24, fontSize: "0.875rem", lineHeight: 1.43 }}
              >
                <li>Create a bot with @BotFather and paste its token below.</li>
                <li>Open your new bot and press Start.</li>
                <li>Get your chat ID from @userinfobot, paste it, and save.</li>
              </ol>

              <div>
                <label htmlFor="telegram-token" className="crystal-label">
                  Bot Token
                </label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    id="telegram-token"
                    ref={tokenRef}
                    aria-describedby="telegram-token-help"
                    type="password"
                    autoComplete="off"
                    className="crystal-input"
                    value={token || ""}
                    onChange={(e) =>
                      // Erasing what was typed is not the same as Clear
                      handleChange(
                        "telegram",
                        "token",
                        e.target.value || undefined
                      )
                    }
                    placeholder={
                      showSavedToken
                        ? "Saved. Enter a new token to replace it."
                        : "Enter your Telegram bot token"
                    }
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  <button
                    type="button"
                    onClick={() => clearField("token", tokenRef)}
                    aria-label="Clear Bot Token"
                    disabled={!token && !showSavedToken}
                    className="crystal-button crystal-button-small"
                  >
                    Clear
                  </button>
                </div>
                <p id="telegram-token-help" className="crystal-caption">
                  Create a new bot with{" "}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="crystal-link"
                    style={{ textDecoration: "underline" }}
                  >
                    @BotFather
                  </a>
                  .
                  {hasSavedToken &&
                    " A token is saved. Enter a new token and save to replace it."}
                </p>
              </div>

              <div>
                <label htmlFor="telegram-chatid" className="crystal-label">
                  Chat ID
                </label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    id="telegram-chatid"
                    ref={chatIdRef}
                    aria-describedby="telegram-chatid-help"
                    className="crystal-input"
                    value={config.telegram?.chatId || ""}
                    onChange={(e) =>
                      handleChange("telegram", "chatId", e.target.value)
                    }
                    placeholder="Enter your Telegram chat ID"
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  <button
                    type="button"
                    onClick={() => clearField("chatId", chatIdRef)}
                    aria-label="Clear Chat ID"
                    disabled={!config.telegram?.chatId}
                    className="crystal-button crystal-button-small"
                  >
                    Clear
                  </button>
                </div>
                <p id="telegram-chatid-help" className="crystal-caption">
                  Send a message to{" "}
                  <a
                    href="https://t.me/userinfobot"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="crystal-link"
                    style={{ textDecoration: "underline" }}
                  >
                    @userinfobot
                  </a>{" "}
                  to get your chat ID.
                </p>
              </div>

              <div>
                <label htmlFor="telegram-link-target" className="crystal-label">
                  Address links in alerts
                </label>
                <select
                  id="telegram-link-target"
                  className="crystal-input"
                  data-testid="telegram-link-target"
                  style={{ width: "100%", maxWidth: "100%" }}
                  value={linkTarget}
                  aria-describedby={
                    linkTarget === "api"
                      ? "telegram-link-target-help"
                      : undefined
                  }
                  onChange={(e) =>
                    handleChange("telegram", "linkTarget", e.target.value)
                  }
                >
                  <option value="api">API Endpoint from Settings</option>
                  <option value="public">Public mempool.space</option>
                  <option value="none">No link (plain text)</option>
                </select>
                {linkTarget === "api" && (
                  <p id="telegram-link-target-help" className="crystal-caption">
                    On Umbrel this link won&apos;t open from your phone. Choose No
                    link to keep addresses private, or Public mempool.space.
                  </p>
                )}
              </div>

              <Switch
                label="Show link previews (unfurl address links in Telegram)"
                checked={config.telegram?.linkPreview !== false}
                onChange={(e) =>
                  handleChange("telegram", "linkPreview", e.target.checked)
                }
                disabled={linkTarget === "none"}
                data-testid="telegram-link-preview"
              />
            </div>
          </div>

          <div className="crystal-flex-right" style={{ marginTop: 24 }}>
            <button
              className="crystal-button crystal-button-primary"
              type="submit"
              disabled={!loaded || saving}
              data-testid="save-integrations"
              aria-busy={saving}
            >
              {saving ? "Saving..." : "Save Integrations"}
            </button>
          </div>
        </div>
      </div>

      <CrystalNotification
        open={notification.open}
        onClose={handleCloseNotification}
        message={notification.message}
        severity={notification.severity}
      />
    </SubmitForm>
  );
}

export default Integrations;
