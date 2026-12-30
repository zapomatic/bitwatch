import React from "react";
import { Box, Typography, Tooltip } from "@mui/material";
import {
  Check as CheckIcon,
  Warning as WarningIcon,
  NotificationsActive as NotificationsActiveIcon,
  CheckCircle as CheckCircleIcon,
  Refresh as RefreshIcon,
} from "../components/icons.js";
import { formatSatoshis } from "../utils/format";

const BalanceCell = ({
  changed,
  displayBtc,
  error,
  errorMessage,
  expect,
  label,
  monitor,
  pending,
  queued,
  type,
  value,
  dataTestId,
}) => {
  // Get the monitoring setting for this specific type
  const monitoringSetting = monitor?.[type] || null;

  // Helper to render monitoring icon
  const renderMonitoringIcon = () => {
    // Individual address row - must have monitoring status
    if (monitor) {
      const typeLabel = type.replace("_", " ");
      if (!monitoringSetting) {
        console.error(
          `Missing monitoring setting for ${type} on address ${dataTestId}`
        );
        return (
          <WarningIcon
            className="crystal-text-warning"
            sx={{ fontSize: "1rem" }}
            titleAccess={`Missing monitoring setting for ${typeLabel}`}
            data-testid={`${dataTestId}-${type}-alert-icon`}
          />
        );
      }

      return monitoringSetting === "auto-accept" ? (
        <CheckCircleIcon
          className="crystal-text-success"
          sx={{ fontSize: "1rem" }}
          titleAccess={`Auto-accept monitoring for ${typeLabel}`}
          data-testid={`${dataTestId}-auto-accept-icon`}
        />
      ) : (
        <NotificationsActiveIcon
          className="crystal-text-warning"
          sx={{ fontSize: "1rem" }}
          titleAccess={`Alert monitoring for ${typeLabel}`}
          data-testid={`${dataTestId}-alert-icon`}
        />
      );
    }

    // Summary row - show verification status. Nothing is verified while an
    // address is pending or errored, so only the warning or no icon is shown.
    if (changed) {
      return (
        <WarningIcon
          className="crystal-text-warning"
          sx={{ fontSize: "1rem" }}
          titleAccess="Unaccepted balance changes"
        />
      );
    }
    if (pending || error) {
      return null;
    }
    return (
      <CheckIcon
        className="crystal-text-success"
        sx={{ fontSize: "1rem" }}
        titleAccess="Balances match expected"
      />
    );
  };

  // Convert values to numbers and handle undefined/null
  const actualValue = Number(value) || 0;
  const expectedValue = Number(expect) || 0;
  const diff = actualValue - expectedValue;

  return (
    <Box className="crystal-flex crystal-flex-start crystal-gap-1">
      {label && <Typography className="crystal-text">{label}</Typography>}
      {renderMonitoringIcon()}
      <Box className="crystal-flex crystal-flex-start crystal-gap-1">
        <Box
          component="span"
          className="crystal-text"
          data-testid={dataTestId}
          sx={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            gap: "4px",
          }}
        >
          <Box
            component="span"
            sx={{
              color:
                pending || actualValue === 0 ? "#a5a0c4" : "inherit",
            }}
          >
            {pending
              ? "queued..."
              : error
              ? "—"
              : formatSatoshis(actualValue, displayBtc)}
          </Box>
          <Tooltip title={queued ? "Balance update queued" : ""}>
            <RefreshIcon
              className="crystal-text-secondary"
              sx={{
                fontSize: "1rem",
                visibility: queued ? "visible" : "hidden",
                animation: queued ? "spin 1s linear infinite" : "none",
                "@media (prefers-reduced-motion: reduce)": {
                  animation: "none",
                },
                "@keyframes spin": {
                  "0%": { transform: "rotate(0deg)" },
                  "100%": { transform: "rotate(360deg)" },
                },
              }}
            />
          </Tooltip>
          {!pending && !error && diff !== 0 && (
            <Typography
              component="span"
              className={`crystal-text ${
                diff > 0 ? "crystal-text-success" : "crystal-text-danger"
              }`}
              sx={{ fontSize: "0.9em", fontWeight: 500 }}
              data-testid={`${dataTestId}-diff`}
            >
              ({diff > 0 ? "+" : ""}
              {formatSatoshis(diff, displayBtc)})
            </Typography>
          )}
        </Box>
        {error && (
          <Tooltip
            title={
              errorMessage
                ? `Failed to fetch balance: ${errorMessage}`
                : "Failed to fetch balance"
            }
          >
            <button
              type="button"
              aria-label={
                errorMessage
                  ? `Failed to fetch balance: ${errorMessage}`
                  : "Failed to fetch balance"
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: 0,
                border: 0,
                background: "transparent",
                color: "inherit",
                cursor: "help",
              }}
            >
              <WarningIcon
                className="crystal-text-warning"
                sx={{ fontSize: "1rem" }}
                aria-hidden="true"
              />
            </button>
          </Tooltip>
        )}
      </Box>
    </Box>
  );
};

export default BalanceCell;
