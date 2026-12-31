import React, { memo, useState } from "react";
import IconButtonStyled from "../components/IconButtonStyled";
import Tooltip from "../components/ui/Tooltip.js";
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  Check as CheckIcon,
  Refresh as RefreshIcon,
} from "../components/icons.js";
import BalanceCell from "./BalanceCell";
import { hasUnacceptedChange } from "../utils/collection";
import socketIO from "../io";
import { ADDRESS_DISPLAY_LENGTH } from "../config";
import CopyButton from "./CopyButton";

const AddressCell = ({ address, apiEndpoint, setNotification }) => {
  return (
    <div className="crystal-flex-start crystal-gap-1">
      <a
        href={`${apiEndpoint || 'https://mempool.space'}/address/${address}`}
        target="_blank"
        rel="noopener noreferrer"
        className="crystal-link"
        onClick={(e) => e.stopPropagation()}
      >
        {`${address.slice(0, ADDRESS_DISPLAY_LENGTH)}...`}
      </a>
      <CopyButton
        value={address}
        setNotification={setNotification}
        tooltip="Copy full address"
        label="Copy full address"
      />
    </div>
  );
};

const AddressRow = ({
  address,
  collectionName,
  descriptorName,
  extendedKeyName,
  displayBtc,
  setNotification,
  onDelete,
  onEditAddress,
  apiEndpoint,
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsRefreshing(true);
    setNotification({
      open: true,
      message: `Refreshing balance for ${address.name}...`,
      severity: "info",
    });
    socketIO.emit(
      "refreshBalance",
      {
        collectionName,
        descriptorName,
        extendedKeyName,
        address: address.address,
      },
      (response) => {
        setIsRefreshing(false);
        if (response.error) {
          setNotification({
            open: true,
            message: `Failed to refresh balance: ${response.error}`,
            severity: "error",
          });
        } else {
          setNotification({
            open: true,
            message: "Balance refresh queued",
            severity: "success",
          });
        }
      }
    );
  };

  const handleEdit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onEditAddress(collectionName, {
      ...address,
      collectionName,
      extendedKeyName,
      descriptorName,
    });
  };

  const handleDelete = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onDelete({
      collectionName,
      address: address.address,
      extendedKeyName,
      descriptorName,
      message: extendedKeyName
        ? `Remove address ${address.address} from extended key "${extendedKeyName}"?`
        : descriptorName
        ? `Remove address ${address.address} from descriptor "${descriptorName}"?`
        : `Remove address ${address.address} from collection "${collectionName}"?`,
    });
  };

  const handleSaveExpected = (e) => {
    e.preventDefault();
    e.stopPropagation();
    socketIO.emit(
      "saveExpected",
      {
        collectionName,
        address: address.address,
        actual: address.actual,
        expect: address.actual,
        extendedKeyName,
        descriptorName,
      },
      (response) => {
        if (response.error) {
          setNotification({
            open: true,
            message: `Failed to save expected balance: ${response.error}`,
            severity: "error",
          });
        } else {
          setNotification({
            open: true,
            message: "Expectations saved successfully",
            severity: "success",
          });
        }
      }
    );
  };

  // Helper to check if any balance has changed
  const hasBalanceChanges =
    hasUnacceptedChange(address, "chain") ||
    hasUnacceptedChange(address, "mempool");

  const testId = address.address;

  return (
    <tr
      className="crystal-table-row address-row"
      data-testid={`${testId}-row`}
      aria-label={`Address ${address.name}`}
    >
      <td>
        <span
          className="crystal-text address-text"
          data-testid={`${testId}-name`}
        >
          {address.name}
        </span>
      </td>
      <td>
        <AddressCell
          address={address.address}
          apiEndpoint={apiEndpoint}
          setNotification={setNotification}
        />
      </td>
      <td className="crystal-table-cell">
        <div className="crystal-flex-start">
          <BalanceCell
            label="In:"
            value={address.actual?.chain_in}
            expect={address.expect?.chain_in}
            displayBtc={displayBtc}
            error={address.error}
            errorMessage={address.errorMessage}
            pending={!address.actual && !address.error}
            queued={address.queued}
            monitor={address.monitor}
            type="chain_in"
            dataTestId={`${testId}-chain-in`}
          />
        </div>
        <div className="crystal-flex-start" style={{ marginTop: 8 }}>
          <BalanceCell
            label="Out:"
            value={address.actual?.chain_out}
            expect={address.expect?.chain_out}
            displayBtc={displayBtc}
            error={address.error}
            errorMessage={address.errorMessage}
            pending={!address.actual && !address.error}
            queued={address.queued}
            monitor={address.monitor}
            type="chain_out"
            dataTestId={`${testId}-chain-out`}
          />
        </div>
      </td>
      <td className="crystal-table-cell">
        <div className="crystal-flex-start">
          <BalanceCell
            label="In:"
            value={address.actual?.mempool_in}
            expect={address.expect?.mempool_in}
            displayBtc={displayBtc}
            error={address.error}
            errorMessage={address.errorMessage}
            pending={!address.actual && !address.error}
            queued={address.queued}
            monitor={address.monitor}
            type="mempool_in"
            dataTestId={`${testId}-mempool-in`}
          />
        </div>
        <div className="crystal-flex-start" style={{ marginTop: 8 }}>
          <BalanceCell
            label="Out:"
            value={address.actual?.mempool_out}
            expect={address.expect?.mempool_out}
            displayBtc={displayBtc}
            error={address.error}
            errorMessage={address.errorMessage}
            pending={!address.actual && !address.error}
            queued={address.queued}
            monitor={address.monitor}
            type="mempool_out"
            dataTestId={`${testId}-mempool-out`}
          />
        </div>
      </td>
      <td>
        <Tooltip
          describeChild
          title={
            address.trackWebsocket
              ? "Live tracking on. If your server's limit is reached, this address updates on the regular check."
              : "Live tracking off. This address updates on the regular check."
          }
        >
          <span
            tabIndex={0}
            role="img"
            aria-label={`WebSocket tracking ${address.trackWebsocket ? "enabled" : "disabled"}`}
            style={{
              color: address.trackWebsocket ? "#4CAF50" : "#a5a0c4",
              whiteSpace: "nowrap",
            }}
          >
            {address.trackWebsocket ? "● On" : "○ Off"}
          </span>
        </Tooltip>
      </td>
      <td>
        <div className="crystal-flex-right crystal-gap-1">
          <IconButtonStyled
            icon={<RefreshIcon />}
            onClick={handleRefresh}
            data-testid={`${testId}-refresh-button`}
            aria-label="Refresh balance"
            title="Refresh balance"
            disabled={isRefreshing}
          />
          <IconButtonStyled
            onClick={handleEdit}
            icon={<EditIcon />}
            data-testid={`${testId}-edit-button`}
            aria-label="Edit address"
            title="Edit address"
          />
          {hasBalanceChanges && (
            <IconButtonStyled
              variant="success"
              onClick={handleSaveExpected}
              icon={<CheckIcon />}
              data-testid={`${testId}-accept-button`}
              aria-label="Accept balance changes"
              title="Accept balance changes"
            />
          )}
          <IconButtonStyled
            onClick={handleDelete}
            icon={<DeleteIcon />}
            variant="danger"
            data-testid={`${testId}-delete-button`}
            aria-label="Delete address"
            title="Delete address"
          />
        </div>
      </td>
    </tr>
  );
};

export default memo(AddressRow);
