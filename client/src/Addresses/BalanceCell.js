import React, { memo } from "react";
import Tooltip from "../components/ui/Tooltip.js";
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
            titleAccess={`Missing monitoring setting for ${typeLabel}`}
            data-testid={`${dataTestId}-${type}-alert-icon`}
          />
        );
      }

      return monitoringSetting === "auto-accept" ? (
        <CheckCircleIcon
          className="crystal-text-success"
          titleAccess={`Auto-accept monitoring for ${typeLabel}`}
          data-testid={`${dataTestId}-auto-accept-icon`}
        />
      ) : (
        <NotificationsActiveIcon
          className="crystal-text-warning"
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
        titleAccess="Balances match expected"
      />
    );
  };

  // Convert values to numbers and handle undefined/null
  const actualValue = Number(value) || 0;
  const expectedValue = Number(expect) || 0;
  const diff = actualValue - expectedValue;

  return (
    <div className="balance-cell crystal-flex-start crystal-gap-1">
      {label && <span className="crystal-text address-text">{label}</span>}
      {renderMonitoringIcon()}
      <div className="crystal-flex-start crystal-gap-1">
        <span
          className="crystal-text crystal-flex-start crystal-gap-1"
          data-testid={dataTestId}
        >
          <span
            style={{
              color: pending || actualValue === 0 ? "#a5a0c4" : "inherit",
            }}
          >
            {pending
              ? "queued..."
              : error
              ? "—"
              : formatSatoshis(actualValue, displayBtc)}
          </span>
          {queued ? (
            <Tooltip title="Balance update queued">
              <RefreshIcon
                className="crystal-text-secondary balance-queued-icon"
                aria-label="Balance update queued"
              />
            </Tooltip>
          ) : (
            // Address rows hold the icon's place so the columns do not shift
            monitor && (
              <span className="balance-queued-spacer" aria-hidden="true" />
            )
          )}
          {!pending && !error && diff !== 0 && (
            <span
              className={`crystal-text ${
                diff > 0 ? "crystal-text-success" : "crystal-text-danger"
              }`}
              style={{ fontSize: "0.9em", fontWeight: 500 }}
              data-testid={`${dataTestId}-diff`}
            >
              ({diff > 0 ? "+" : ""}
              {formatSatoshis(diff, displayBtc)})
            </span>
          )}
        </span>
        {error && (
          <Tooltip title={errorMessage || "Failed to fetch balance"}>
            <button
              type="button"
              className="balance-error"
              aria-label={errorMessage || "Failed to fetch balance"}
            >
              <WarningIcon className="crystal-text-warning" />
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  );
};

export default memo(BalanceCell);
