import React, { useState, useEffect } from "react";
import {
  TableRow,
  TableCell,
  Box,
  IconButton,
  Typography,
  Collapse,
  Table,
  TableHead,
  TableBody,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
} from "@mui/material";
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
import SubmitForm from "../components/SubmitForm";
import DerivedSetRow from "./DerivedSetRow";
import BalanceCell from "./BalanceCell";
import ExtendedKeyDialog from "./ExtendedKeyDialog";
import DescriptorDialog from "./DescriptorDialog";
import AddressDialog from "./AddressDialog";
import { calculateCollectionTotals } from "../utils/collection";
import AddressTable from "./AddressTable";
import {
  getStoredExpandedState,
  setStoredExpandedState,
} from "../utils/expandedState";

const CollectionRow = ({
  collection,
  onDelete,
  onAddAddress,
  onAddExtendedKey,
  onAddDescriptor,
  onEditDescriptor,
  onEditExtendedKey,
  onRenameCollection,
  onSetCollectionNotify,
  onEditAddress,
  displayBtc,
  setNotification,
  autoShowAddForm,
  apiEndpoint,
}) => {
  const [isExpanded, setIsExpanded] = useState(() => {
    return getStoredExpandedState(collection.name) ?? autoShowAddForm;
  });
  const [newName, setNewName] = useState(collection.name);
  const [isEditing, setIsEditing] = useState(false);
  const [extendedKeyDialogOpen, setExtendedKeyDialogOpen] = useState(false);
  const [descriptorDialogOpen, setDescriptorDialogOpen] = useState(false);
  const [addressDialogOpen, setAddressDialogOpen] = useState(false);
  const [editingDescriptor, setEditingDescriptor] = useState(null);
  const [editingExtendedKey, setEditingExtendedKey] = useState(null);
  const [notifyDialogOpen, setNotifyDialogOpen] = useState(false);
  const [notifyChatId, setNotifyChatId] = useState(
    collection.notify?.chatId || ""
  );

  useEffect(() => {
    const hasContent =
      collection.addresses?.length > 0 ||
      collection.extendedKeys?.length > 0 ||
      collection.descriptors?.length > 0;

    if (hasContent) {
      const storedState = getStoredExpandedState(collection.name);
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
    collection.name,
  ]);

  // Keep the local notify field in sync with server-pushed state
  useEffect(() => {
    setNotifyChatId(collection.notify?.chatId || "");
  }, [collection.notify?.chatId]);

  // Reset each draft when its editor opens, so a cancelled or rejected value
  // is not offered again
  const openNotifyDialog = () => {
    setNotifyChatId(collection.notify?.chatId || "");
    setNotifyDialogOpen(true);
  };

  const startRename = () => {
    setNewName(collection.name);
    setIsEditing(true);
  };

  const handleSaveNotify = () => {
    onSetCollectionNotify(collection.name, notifyChatId.trim());
    setNotifyDialogOpen(false);
  };

  const handleExpandClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const newExpandedState = !isExpanded;
    setIsExpanded(newExpandedState);
    // Only set localStorage when user explicitly expands/collapses
    setStoredExpandedState(collection.name, newExpandedState);
  };

  const handleAddClick = () => {
    setAddressDialogOpen(true);
  };

  const handleAddExtendedKey = () => {
    setExtendedKeyDialogOpen(true);
    setIsExpanded(true);
  };

  const handleAddDescriptor = () => {
    setDescriptorDialogOpen(true);
    setIsExpanded(true);
  };

  const handleEditDescriptor = (descriptor) => {
    setEditingDescriptor(descriptor);
    setDescriptorDialogOpen(true);
  };

  const handleEditExtendedKey = (extendedKey) => {
    setEditingExtendedKey(extendedKey);
    setExtendedKeyDialogOpen(true);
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

    if (trimmedName === collection.name) {
      setIsEditing(false);
      return;
    }

    onRenameCollection(collection.name, trimmedName);
    setIsEditing(false);
  };

  const totals = calculateCollectionTotals(collection);
  const isEmpty =
    !(collection.addresses?.length > 0) &&
    !(collection.extendedKeys?.length > 0) &&
    !(collection.descriptors?.length > 0);

  return (
    <>
      <TableRow
        className="crystal-table-row collection-row"
        sx={{ "& > *": { borderBottom: "unset" } }}
      >
        <TableCell>
          <Box sx={{ display: "flex", alignItems: "center" }}>
            <IconButton
              size="small"
              onClick={handleExpandClick}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${collection.name} collection`}
              sx={{ mr: 1 }}
            >
              {isExpanded ? <ExpandLess /> : <ExpandMore />}
            </IconButton>
            {isEditing ? (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 0.5,
                  width: "100%",
                }}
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
                  data-testid={`${collection.name}-edit-input`}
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
                  data-testid={`${collection.name}-save`}
                />
                <IconButtonStyled
                  icon={<CloseIcon />}
                  onClick={() => setIsEditing(false)}
                  title="Cancel"
                  aria-label="Cancel rename"
                  data-testid={`${collection.name}-cancel`}
                />
              </Box>
            ) : (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                }}
              >
                <Typography
                  variant="body2"
                  data-testid={`${collection.name}-name`}
                >
                  {collection.name}
                </Typography>
                <IconButtonStyled
                  icon={<EditIcon />}
                  onClick={startRename}
                  title="Rename collection"
                  data-testid={`${collection.name}-edit`}
                />
              </Box>
            )}
          </Box>
        </TableCell>
        <TableCell className="crystal-table-cell">
          {totals.addressCount}
        </TableCell>
        <TableCell className="crystal-table-cell">
          <Box className="crystal-flex crystal-flex-start">
            <BalanceCell
              value={totals.chain_in - totals.chain_out}
              expect={totals.expect_chain_in - totals.expect_chain_out}
              changed={totals.chainChanged}
              displayBtc={displayBtc}
              error={totals.hasError}
              pending={totals.hasPending}
            />
          </Box>
        </TableCell>
        <TableCell className="crystal-table-cell">
          <Box className="crystal-flex crystal-flex-start">
            <BalanceCell
              value={totals.mempool_in - totals.mempool_out}
              expect={totals.expect_mempool_in - totals.expect_mempool_out}
              changed={totals.mempoolChanged}
              displayBtc={displayBtc}
              error={totals.hasError}
              pending={totals.hasPending}
            />
          </Box>
        </TableCell>
        <TableCell align="right">
          <Box className="crystal-flex crystal-flex-right crystal-gap-1">
            <IconButtonStyled
              onClick={handleAddClick}
              icon={<VpnKeyIcon />}
              size="small"
              title="Add Address"
              data-testid={`${collection.name}-add-address`}
              aria-label="Add address to collection"
            />
            <IconButtonStyled
              onClick={handleAddExtendedKey}
              icon={<KeyIcon />}
              size="small"
              title="Add Extended Key"
              data-testid={`${collection.name}-add-extended-key`}
              aria-label="Add extended key to collection"
            />
            <IconButtonStyled
              onClick={handleAddDescriptor}
              icon={<GroupsIcon />}
              size="small"
              title="Add Descriptor"
              data-testid={`${collection.name}-add-descriptor`}
              aria-label="Add descriptor to collection"
            />
            <IconButtonStyled
              onClick={openNotifyDialog}
              icon={<NotificationsIcon />}
              size="small"
              title={
                collection.notify?.chatId
                  ? `Notifications: chat ${collection.notify.chatId}`
                  : "Set notification chat ID"
              }
              variant={collection.notify?.chatId ? "success" : "default"}
              data-testid={`${collection.name}-notify-button`}
              aria-label="Set collection notification chat ID"
            />
            <IconButtonStyled
              onClick={() => onDelete({ collectionName: collection.name })}
              icon={<DeleteIcon />}
              size="small"
              variant="danger"
              title="Delete Collection"
              data-testid={`${collection.name}-delete-button`}
              aria-label="Delete collection"
            />
          </Box>
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell style={{ paddingBottom: 0, paddingTop: 0 }} colSpan={5}>
          <Collapse in={isExpanded} timeout="auto" unmountOnExit>
            <Box sx={{ margin: 0 }}>
              {/* Single Addresses Table */}
              {collection.addresses?.length > 0 && (
                <Box sx={{ mb: 0 }}>
                  <AddressTable
                    addresses={collection.addresses}
                    collectionName={collection.name}
                    displayBtc={displayBtc}
                    setNotification={setNotification}
                    onDelete={onDelete}
                    onEditAddress={onEditAddress}
                    dataTestId={`${collection.name}-address-list`}
                    apiEndpoint={apiEndpoint}
                  />
                </Box>
              )}

              {/* Extended Keys and Descriptors Table */}
              {(collection.extendedKeys?.length > 0 ||
                collection.descriptors?.length > 0) && (
                <Box sx={{ mb: 1 }}>
                  <Table
                    size="small"
                    className="crystal-table address-subtable"
                  >
                    <TableHead>
                      <TableRow>
                        <TableCell>Name</TableCell>
                        <TableCell>Key/Descriptor</TableCell>
                        <TableCell>Addresses</TableCell>
                        <TableCell>Chain Balance</TableCell>
                        <TableCell>Mempool Balance</TableCell>
                        <TableCell aria-label="Actions" />
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(collection.extendedKeys || []).map((extendedKey) => (
                        <DerivedSetRow
                          key={extendedKey.name}
                          item={extendedKey}
                          id={extendedKey.key}
                          kind="extendedKey"
                          onEdit={handleEditExtendedKey}
                          onDelete={onDelete}
                          collection={collection}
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
                          collection={collection}
                          onEdit={handleEditDescriptor}
                          onDelete={onDelete}
                          onEditAddress={onEditAddress}
                          displayBtc={displayBtc}
                          setNotification={setNotification}
                          apiEndpoint={apiEndpoint}
                        />
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              )}

              {isEmpty && (
                // The table can be wider than a phone screen; this must not be
                <Box sx={{ py: 2, maxWidth: "calc(100vw - 100px)" }}>
                  <Typography sx={{ mb: 2, color: "text.secondary" }}>
                    This collection has no addresses yet.
                  </Typography>
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    <Button
                      className="crystal-button"
                      size="small"
                      onClick={handleAddClick}
                      data-testid={`${collection.name}-empty-add-address`}
                    >
                      Add Address
                    </Button>
                    <Button
                      className="crystal-button"
                      size="small"
                      onClick={handleAddExtendedKey}
                      data-testid={`${collection.name}-empty-add-extended-key`}
                    >
                      Add Extended Key
                    </Button>
                    <Button
                      className="crystal-button"
                      size="small"
                      onClick={handleAddDescriptor}
                      data-testid={`${collection.name}-empty-add-descriptor`}
                    >
                      Add Descriptor
                    </Button>
                  </Box>
                </Box>
              )}
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
      <ExtendedKeyDialog
        open={extendedKeyDialogOpen}
        onClose={() => {
          setExtendedKeyDialogOpen(false);
          setEditingExtendedKey(null);
        }}
        onSave={editingExtendedKey ? onEditExtendedKey : onAddExtendedKey}
        collectionName={collection.name}
        extendedKey={editingExtendedKey}
      />
      <DescriptorDialog
        open={descriptorDialogOpen}
        onClose={() => {
          setDescriptorDialogOpen(false);
          setEditingDescriptor(null);
        }}
        onSave={editingDescriptor ? onEditDescriptor : onAddDescriptor}
        collectionName={collection.name}
        descriptor={editingDescriptor}
      />
      <AddressDialog
        open={addressDialogOpen}
        onClose={() => setAddressDialogOpen(false)}
        onSave={(data) =>
          onAddAddress(
            collection.name,
            data.name,
            data.address,
            data.monitor,
            data.trackWebsocket,
            data.notify
          )
        }
      />
      <Dialog
        open={notifyDialogOpen}
        onClose={() => setNotifyDialogOpen(false)}
        maxWidth="xs"
        fullWidth
        data-testid={`${collection.name}-notify-dialog`}
      >
        <SubmitForm onSubmit={handleSaveNotify}>
          <DialogTitle>Collection Notification Chat ID</DialogTitle>
          <DialogContent>
            <Box sx={{ pt: 2 }}>
              <TextField
                autoFocus
                label="Notification Chat ID (optional)"
                value={notifyChatId}
                onChange={(e) => setNotifyChatId(e.target.value)}
                helperText="Telegram chat ID to alert for this collection. Leave blank to use the global default. Extended keys, descriptors, and individual addresses can override this. The recipient must send /start to your bot first."
                fullWidth
                inputProps={{
                  "data-testid": `${collection.name}-notify-chatid-input`,
                  "aria-label": "Collection notification chat ID",
                }}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => setNotifyDialogOpen(false)}
              data-testid={`${collection.name}-notify-cancel`}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              data-testid={`${collection.name}-notify-save`}
            >
              Save
            </Button>
          </DialogActions>
        </SubmitForm>
      </Dialog>
    </>
  );
};

export default CollectionRow;
