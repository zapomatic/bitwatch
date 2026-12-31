import React, { memo, useState, useEffect } from "react";
import {
  ExpandLess,
  ExpandMore,
  Edit as EditIcon,
  Delete as DeleteIcon,
  VpnKey as VpnKeyIcon,
  Key as KeyIcon,
  Groups as GroupsIcon,
  Notifications as NotificationsIcon,
  CheckBox as CheckBoxIcon,
  Close as CloseIcon,
} from "../components/icons.js";
import IconButtonStyled from "../components/IconButtonStyled";
import DerivedSetRow from "./DerivedSetRow";
import BalanceCell from "./BalanceCell";
import AddressTable from "./AddressTable";
import {
  getStoredExpandedState,
  setStoredExpandedState,
} from "../utils/expandedState";

const CollectionRow = ({
  collectionName,
  collection,
  totals,
  onDelete,
  onAddAddress,
  onAddExtendedKey,
  onAddDescriptor,
  onEditDescriptor,
  onEditExtendedKey,
  onRenameCollection,
  onNotify,
  onEditAddress,
  displayBtc,
  setNotification,
  autoShowAddForm,
  apiEndpoint,
}) => {
  const [isExpanded, setIsExpanded] = useState(() => {
    return getStoredExpandedState(collectionName) ?? autoShowAddForm;
  });
  const [newName, setNewName] = useState(collectionName);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    const hasContent =
      collection.addresses?.length > 0 ||
      collection.extendedKeys?.length > 0 ||
      collection.descriptors?.length > 0;

    if (hasContent) {
      const storedState = getStoredExpandedState(collectionName);
      // Auto-expand only when the user has no saved preference for this
      // collection. It is undefined for a collection that was never toggled
      // (older clients could also leave null), so treat both as "no
      // preference" or a freshly added address stays hidden.
      if (storedState === null || storedState === undefined) {
        setIsExpanded(true);
      }
    }
  }, [
    collection.addresses?.length,
    collection.extendedKeys?.length,
    collection.descriptors?.length,
    collectionName,
  ]);

  // Reset the draft when the editor opens, so a cancelled or rejected name is
  // not offered again
  const startRename = () => {
    setNewName(collectionName);
    setIsEditing(true);
  };

  const handleExpandClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const newExpandedState = !isExpanded;
    setIsExpanded(newExpandedState);
    // Only set localStorage when user explicitly expands/collapses
    setStoredExpandedState(collectionName, newExpandedState);
  };

  const handleAddClick = () => onAddAddress(collectionName);

  const handleAddExtendedKey = () => {
    onAddExtendedKey(collectionName);
    setIsExpanded(true);
  };

  const handleAddDescriptor = () => {
    onAddDescriptor(collectionName);
    setIsExpanded(true);
  };

  const handleRenameCollection = () => {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setNotification({
        open: true,
        message: "Please provide a name for the collection",
        severity: "error",
      });
      return;
    }

    if (trimmedName === collectionName) {
      setIsEditing(false);
      return;
    }

    onRenameCollection(collectionName, trimmedName);
    setIsEditing(false);
  };

  const isEmpty =
    !(collection.addresses?.length > 0) &&
    !(collection.extendedKeys?.length > 0) &&
    !(collection.descriptors?.length > 0);

  return (
    <>
      <tr className="crystal-table-row collection-row">
        <td>
          <div className="crystal-flex-start">
            <button
              type="button"
              className="crystal-round-button expand-button"
              onClick={handleExpandClick}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${collectionName} collection`}
            >
              {isExpanded ? <ExpandLess /> : <ExpandMore />}
            </button>
            {isEditing ? (
              <div
                className="crystal-flex-start crystal-gap-1"
                style={{ width: "100%" }}
              >
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleRenameCollection();
                    } else if (e.key === "Escape") {
                      setIsEditing(false);
                    }
                  }}
                  autoFocus
                  className="crystal-input"
                  aria-label="Collection name"
                  data-testid={`${collectionName}-edit-input`}
                  style={{
                    flex: 1,
                    // A percentage width lets the table column shrink on phones
                    width: "100%",
                    minWidth: "120px",
                  }}
                />
                <IconButtonStyled
                  icon={<CheckBoxIcon />}
                  onClick={handleRenameCollection}
                  title="Save"
                  data-testid={`${collectionName}-save`}
                />
                <IconButtonStyled
                  icon={<CloseIcon />}
                  onClick={() => setIsEditing(false)}
                  title="Cancel"
                  aria-label="Cancel rename"
                  data-testid={`${collectionName}-cancel`}
                />
              </div>
            ) : (
              <div className="collection-name">
                <span data-testid={`${collectionName}-name`}>
                  {collectionName}
                </span>
                <IconButtonStyled
                  icon={<EditIcon />}
                  onClick={startRename}
                  title="Rename collection"
                  data-testid={`${collectionName}-edit`}
                />
              </div>
            )}
          </div>
        </td>
        <td className="crystal-table-cell">
          {totals.addressCount}
        </td>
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
              onClick={handleAddClick}
              icon={<VpnKeyIcon />}
              title="Add Address"
              data-testid={`${collectionName}-add-address`}
              aria-label="Add address to collection"
            />
            <IconButtonStyled
              onClick={handleAddExtendedKey}
              icon={<KeyIcon />}
              title="Add Extended Key"
              data-testid={`${collectionName}-add-extended-key`}
              aria-label="Add extended key to collection"
            />
            <IconButtonStyled
              onClick={handleAddDescriptor}
              icon={<GroupsIcon />}
              title="Add Descriptor"
              data-testid={`${collectionName}-add-descriptor`}
              aria-label="Add descriptor to collection"
            />
            <IconButtonStyled
              onClick={() =>
                onNotify(collectionName, collection.notify?.chatId || "")
              }
              icon={<NotificationsIcon />}
              title={
                collection.notify?.chatId
                  ? `Notifications: chat ${collection.notify.chatId}`
                  : "Set notification chat ID"
              }
              variant={collection.notify?.chatId ? "success" : undefined}
              data-testid={`${collectionName}-notify-button`}
              aria-label="Set collection notification chat ID"
            />
            <IconButtonStyled
              onClick={() => onDelete({ collectionName })}
              icon={<DeleteIcon />}
              variant="danger"
              title="Delete Collection"
              data-testid={`${collectionName}-delete-button`}
              aria-label="Delete collection"
            />
          </div>
        </td>
      </tr>
      <tr className="details-row">
        <td colSpan={5}>
          {isExpanded && (
            <>
              {/* Single Addresses Table */}
              {collection.addresses?.length > 0 && (
                <AddressTable
                  addresses={collection.addresses}
                  collectionName={collectionName}
                  displayBtc={displayBtc}
                  setNotification={setNotification}
                  onDelete={onDelete}
                  onEditAddress={onEditAddress}
                  dataTestId={`${collectionName}-address-list`}
                  apiEndpoint={apiEndpoint}
                />
              )}

              {/* Extended Keys and Descriptors Table */}
              {(collection.extendedKeys?.length > 0 ||
                collection.descriptors?.length > 0) && (
                <div style={{ marginBottom: 8 }}>
                  <table className="crystal-table address-subtable">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Key/Descriptor</th>
                        <th>Addresses</th>
                        <th>Chain Balance</th>
                        <th>Mempool Balance</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {(collection.extendedKeys || []).map((extendedKey) => (
                        <DerivedSetRow
                          key={extendedKey.name}
                          item={extendedKey}
                          id={extendedKey.key}
                          kind="extendedKey"
                          onEdit={onEditExtendedKey}
                          onDelete={onDelete}
                          collectionName={collectionName}
                          displayBtc={displayBtc}
                          setNotification={setNotification}
                          onEditAddress={onEditAddress}
                          apiEndpoint={apiEndpoint}
                        />
                      ))}
                      {(collection.descriptors || []).map((descriptor) => (
                        <DerivedSetRow
                          key={descriptor.name}
                          item={descriptor}
                          id={descriptor.descriptor}
                          kind="descriptor"
                          collectionName={collectionName}
                          onEdit={onEditDescriptor}
                          onDelete={onDelete}
                          onEditAddress={onEditAddress}
                          displayBtc={displayBtc}
                          setNotification={setNotification}
                          apiEndpoint={apiEndpoint}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {isEmpty && (
                <div className="watch-message">
                  <p
                    className="crystal-text-muted address-text"
                    style={{ marginBottom: 16 }}
                  >
                    This collection has no addresses yet.
                  </p>
                  <div
                    className="crystal-flex crystal-gap-2"
                    style={{ flexWrap: "wrap" }}
                  >
                    <button
                      type="button"
                      className="crystal-button crystal-button-small"
                      onClick={handleAddClick}
                      data-testid={`${collectionName}-empty-add-address`}
                    >
                      Add Address
                    </button>
                    <button
                      type="button"
                      className="crystal-button crystal-button-small"
                      onClick={handleAddExtendedKey}
                      data-testid={`${collectionName}-empty-add-extended-key`}
                    >
                      Add Extended Key
                    </button>
                    <button
                      type="button"
                      className="crystal-button crystal-button-small"
                      onClick={handleAddDescriptor}
                      data-testid={`${collectionName}-empty-add-descriptor`}
                    >
                      Add Descriptor
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </td>
      </tr>
    </>
  );
};

export default memo(CollectionRow);
