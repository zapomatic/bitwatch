import React, { memo, useState } from "react";
import {
  ExpandLess,
  ExpandMore,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Refresh as RefreshIcon,
} from "../components/icons.js";
import IconButtonStyled from "../components/IconButtonStyled";
import socketIO from "../io";
import AddressTable from "./AddressTable";
import { ADDRESS_DISPLAY_LENGTH } from "../config";
import BalanceCell from "./BalanceCell";
import { calculateCollectionTotals } from "../utils/collection";
import CopyButton from "./CopyButton";

// Wording and class that differ between the two kinds of derived address set.
const KINDS = {
  extendedKey: {
    noun: "extended key",
    title: "Extended key",
    copyTooltip: "Copy full key",
    copyLabel: "Copy extended key",
    rowClass: "address-row",
  },
  descriptor: {
    noun: "descriptor",
    title: "Descriptor",
    copyTooltip: "Copy full descriptor",
    copyLabel: "Copy descriptor",
    rowClass: "descriptor-row",
  },
};

// Shared, so that a set without addresses does not defeat AddressTable's memo
const NO_ADDRESSES = [];

// A row for an extended key or descriptor and the addresses derived from it.
// `id` is the key or descriptor string itself.
const DerivedSetRow = ({
  item,
  id,
  kind,
  onEdit,
  onDelete,
  collectionName,
  displayBtc,
  setNotification,
  onEditAddress,
  apiEndpoint,
}) => {
  const { noun, title, copyTooltip, copyLabel, rowClass } = KINDS[kind];
  // Field naming this set in delete, refresh and address payloads
  const nameProp = { [`${kind}Name`]: item.name };
  const [isExpanded, setIsExpanded] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleExpandClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsExpanded(!isExpanded);
  };

  const handleEditClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onEdit(collectionName, item);
  };

  const handleDeleteClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onDelete({
      collectionName,
      ...nameProp,
      message: `Delete ${noun} "${item.name}" and all its derived addresses?`,
    });
  };

  const handleRefreshAll = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsRefreshing(true);
    setNotification({
      open: true,
      message: `Refreshing balances for all addresses in ${item.name}...`,
      severity: "info",
    });

    socketIO.emit(
      "refreshBalance",
      {
        collectionName,
        ...nameProp,
      },
      (response) => {
        setIsRefreshing(false);
        if (response.error) {
          setNotification({
            open: true,
            message: `Failed to refresh balances: ${response.error}`,
            severity: "error",
          });
        } else {
          setNotification({
            open: true,
            message: "All addresses queued for refresh",
            severity: "success",
          });
        }
      }
    );
  };

  const totals = calculateCollectionTotals(item);

  return (
    <>
      <tr
        className={`crystal-table-row ${rowClass}`}
        data-testid={`${id}-row`}
        aria-label={`${title} ${item.name}`}
      >
        <td>
          <div className="crystal-flex-start">
            <button
              type="button"
              className="crystal-round-button expand-button"
              onClick={handleExpandClick}
              data-testid={`${id}-expand-button`}
              aria-expanded={isExpanded}
              aria-label={
                isExpanded
                  ? `Collapse ${noun} details`
                  : `Expand ${noun} details`
              }
            >
              {isExpanded ? <ExpandLess /> : <ExpandMore />}
            </button>
            <span data-testid={`${id}-name`}>{item.name}</span>
          </div>
        </td>
        <td>
          <div className="crystal-flex-start crystal-gap-2">
            <span>{id.slice(0, ADDRESS_DISPLAY_LENGTH)}...</span>
            <CopyButton
              value={id}
              setNotification={setNotification}
              tooltip={copyTooltip}
              label={copyLabel}
              testId={`${id}-copy-button`}
            />
          </div>
        </td>
        <td>{(item.addresses || []).length}</td>
        <td className="crystal-table-cell">
          <div className="crystal-flex-start">
            <BalanceCell
              value={totals.chain_in - totals.chain_out}
              expect={totals.expect_chain_in - totals.expect_chain_out}
              changed={totals.chainChanged}
              displayBtc={displayBtc}
              error={totals.hasError}
              errorMessage={totals.errorMessage}
              pending={totals.hasPending}
            />
          </div>
        </td>
        <td className="crystal-table-cell">
          <div className="crystal-flex-start">
            <BalanceCell
              value={totals.mempool_in - totals.mempool_out}
              expect={totals.expect_mempool_in - totals.expect_mempool_out}
              changed={totals.mempoolChanged}
              displayBtc={displayBtc}
              error={totals.hasError}
              errorMessage={totals.errorMessage}
              pending={totals.hasPending}
            />
          </div>
        </td>
        <td>
          <div className="crystal-flex-right crystal-gap-1">
            <IconButtonStyled
              onClick={handleRefreshAll}
              icon={<RefreshIcon />}
              data-testid={`${id}-refresh-all-button`}
              aria-label="Refresh all addresses"
              title="Refresh all addresses"
              disabled={isRefreshing}
            />
            <IconButtonStyled
              onClick={handleEditClick}
              icon={<EditIcon />}
              data-testid={`${id}-edit-button`}
              aria-label={`Edit ${noun}`}
              title={`Edit ${noun}`}
            />
            <IconButtonStyled
              onClick={handleDeleteClick}
              icon={<DeleteIcon />}
              variant="danger"
              data-testid={`${id}-delete-button`}
              aria-label={`Delete ${noun}`}
              title={`Delete ${noun}`}
            />
          </div>
        </td>
      </tr>
      <tr className="details-row">
        <td colSpan={6}>
          {isExpanded && (
            <div className="derived-addresses" data-testid={`${id}-expanded`}>
              <AddressTable
                addresses={item.addresses || NO_ADDRESSES}
                collectionName={collectionName}
                {...nameProp}
                displayBtc={displayBtc}
                setNotification={setNotification}
                onDelete={onDelete}
                onEditAddress={onEditAddress}
                dataTestId={`${id}-address-list`}
                apiEndpoint={apiEndpoint}
              />
            </div>
          )}
        </td>
      </tr>
    </>
  );
};

export default memo(DerivedSetRow);
