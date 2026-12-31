import Addresses from "./Addresses/index.js";
import React, { useEffect, useRef, useState } from "react";
import {
  Settings as SettingsIcon,
  List as WatchListIcon,
  Extension as IntegrationIcon,
} from "./components/icons.js";
import Title from "./Title.js";
import Integrations from "./Integrations";
import Configuration from "./Configuration";
import { usePath } from "./utils/usePath.js";
import StatusFooter from "./components/StatusFooter.js";
import Tooltip from "./components/ui/Tooltip.js";

const PAGES = {
  "/": { title: "Watch List", Page: Addresses },
  "/integrations": { title: "Integrations", Page: Integrations },
  "/config": { title: "Configuration", Page: Configuration },
};

const NAV = [
  { to: "/", label: "Watch List", Icon: WatchListIcon, testId: "watch-list-button" },
  { to: "/integrations", label: "Integrations", Icon: IntegrationIcon, testId: "integrations-button" },
  { to: "/config", label: "Settings", Icon: SettingsIcon, testId: "settings-button" },
];

function NotFound({ path, onHome }) {
  return (
    <div className="crystal-panel" style={{ padding: 24, textAlign: "center" }}>
      <Title>Page not found</Title>
      <p style={{ marginBottom: 16 }}>
        Nothing is at <code>{path}</code>. Check the address, or go back to the
        Watch List.
      </p>
      <button
        type="button"
        className="crystal-button crystal-button-primary"
        onClick={onHome}
      >
        Go to Watch List
      </button>
    </div>
  );
}

function App() {
  const [version, setVersion] = useState("");
  const [path, navigate] = usePath();
  // Addresses typed by hand match regardless of case
  const page = path.toLowerCase();
  const { title = "Page not found", Page } = PAGES[page] ?? {};
  const mainRef = useRef(null);

  useEffect(() => {
    document.title = `${title} — Bitwatch`;
  }, [title]);

  return (
    <div className="app">
      <header className="app-header">
        <img
          src="/bitwatch-512-transparent.png"
          alt=""
          width="32"
          height="32"
        />
        <h1>
          <a
            href="/"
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
          >
            Bitwatch {version}
          </a>
        </h1>
        <nav aria-label="Primary">
          {NAV.map(({ to, label, Icon, testId }) => (
            <Tooltip key={to} title={label}>
              <button
                type="button"
                className="crystal-round-button header-nav-icon"
                onClick={() => navigate(to)}
                aria-label={label}
                aria-current={page === to ? "page" : undefined}
                data-testid={testId}
              >
                <Icon />
              </button>
            </Tooltip>
          ))}
        </nav>
      </header>
      <main ref={mainRef} tabIndex={-1} className="app-main">
        <div className="app-page">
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
        </div>
      </main>
      <StatusFooter onVersion={setVersion} />
    </div>
  );
}

export default App;
