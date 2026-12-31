import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Alert from "../components/ui/Alert.js";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "../components/ui/Dialog.js";
import Title from "../Title.js";
import socketIO from "../io";
import {
  Add as AddIcon,
  ArrowDownward as ArrowDownwardIcon,
  Refresh as RefreshIcon,
  FileDownload as FileDownloadIcon,
  FileUpload as FileUploadIcon,
} from "../components/icons.js";
import "../theme.css";
import CrystalNotification from "../components/CrystalNotification.js";
import AddressDialog from "./AddressDialog.js";
import DerivedSetDialog from "./DerivedSetDialog.js";
import NotifyDialog from "./NotifyDialog.js";
import CollectionRow from "./CollectionRow.js";
import {
  calculateCollectionTotals,
  reuseUnchangedCollections,
  stripEphemeral,
} from "../utils/collection.js";
import { defaultMonitorSettings, getExplorerUrl } from "../config";
import {
  getStoredExpandedState,
  setStoredExpandedState,
  removeStoredExpandedState,
  pruneStoredExpandedState,
} from "../utils/expandedState";
import {
  getStoredDisplayUnit,
  setStoredDisplayUnit,
} from "../utils/storage";

// Unchanged collections keep their object across updates (see
// reuseUnchangedCollections), and with it their totals
const totalsCache = new WeakMap();
const cachedTotals = (collection) => {
  let totals = totalsCache.get(collection);
  if (!totals) {
    totals = calculateCollectionTotals(collection);
    totalsCache.set(collection, totals);
  }
  return totals;
};

const COLUMNS = [
  { field: "name", label: "Collection", testId: "sort-by-name" },
  { field: "addresses", label: "Addresses", testId: "sort-by-addresses" },
  { field: "chain_in", label: "On-Chain", testId: "sort-by-chain" },
  { field: "mempool_in", label: "Mempool", testId: "sort-by-mempool" },
];

// What each sortable column other than the name compares
const SORT_VALUES = {
  addresses: (totals) => totals.addressCount,
  chain_in: (totals) => totals.chain_in - totals.chain_out,
  mempool_in: (totals) => totals.mempool_in - totals.mempool_out,
};

const CLOSED_DIALOG = { open: false, collectionName: null, entry: null };

// Only closes, so a dialog keeps its title and fields while it fades out
const closed = (dialog) => ({ ...dialog, open: false });

// A dialog for a collection that is gone would otherwise add it back on save
const closeIfRemoved = (collections) => (dialog) =>
  dialog.open && !Object.hasOwn(collections, dialog.collectionName)
    ? closed(dialog)
    : dialog;

export default function Addresses() {
  const importInputRef = useRef(null);
  // New names of renames the server has not answered yet
  const pendingRenamesRef = useRef(new Set());
  const [collections, setCollections] = useState({});
  // For callbacks that must keep their identity across updates
  const collectionsRef = useRef(collections);
  useLayoutEffect(() => {
    collectionsRef.current = collections;
  }, [collections]);
  const [explorerUrl, setExplorerUrl] = useState(null);
  const [newCollection, setNewCollection] = useState(null);
  const [justCreatedCollection, setJustCreatedCollection] = useState(null);
  const [deleteDialog, setDeleteDialog] = useState({
    open: false,
    address: null,
    collectionName: null,
    extendedKeyName: null,
    descriptorName: null,
    message: "",
  });
  const [displayBtc, setDisplayBtc] = useState(() => getStoredDisplayUnit());
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState({
    open: false,
    message: "",
    severity: "info",
  });
  const [sortConfig, setSortConfig] = useState({
    field: "name",
    direction: "asc",
  });
  const [importDialog, setImportDialog] = useState({
    open: false,
    file: null,
    error: null,
  });
  // One of each dialog for all rows. `entry` is null when adding.
  const [addressDialog, setAddressDialog] = useState(CLOSED_DIALOG);
  const [extendedKeyDialog, setExtendedKeyDialog] = useState(CLOSED_DIALOG);
  const [descriptorDialog, setDescriptorDialog] = useState(CLOSED_DIALOG);
  const [notifyDialog, setNotifyDialog] = useState({
    open: false,
    collectionName: null,
    chatId: "",
  });

  // Which mutations are waiting for the server, so a repeat click or Enter
  // cannot send them again
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);

  const handleSort = (field) => {
    setSortConfig((prevConfig) => ({
      field,
      direction:
        prevConfig.field === field && prevConfig.direction === "asc"
          ? "desc"
          : "asc",
    }));
  };

  const sortedCollections = useMemo(() => {
    const value = SORT_VALUES[sortConfig.field];
    const sign = sortConfig.direction === "asc" ? 1 : -1;
    return Object.entries(collections)
      .map(([name, collection]) => ({
        name,
        collection,
        totals: cachedTotals(collection),
      }))
      .sort(
        (a, b) =>
          sign *
          (value
            ? value(a.totals) - value(b.totals)
            : a.name.localeCompare(b.name))
      );
  }, [collections, sortConfig]);

  useEffect(() => {
    // Set loading state when component mounts
    setLoading(true);

    // Request initial state when component mounts
    socketIO.emit("requestState");

    // Listen for state updates
    const handleStateUpdate = (updatedState) => {
      // console.log("State update received:", updatedState);
      if (updatedState?.collections) {
        // Forget names removed elsewhere, before any row reads its saved state
        pruneStoredExpandedState([
          ...Object.keys(updatedState.collections),
          ...pendingRenamesRef.current,
        ]);
        // Replace the entire collections state instead of merging, keeping the
        // objects of what did not change
        setCollections((prev) =>
          reuseUnchangedCollections(prev, updatedState.collections)
        );
        const closeGone = closeIfRemoved(updatedState.collections);
        setExtendedKeyDialog(closeGone);
        setDescriptorDialog(closeGone);
        setNotifyDialog(closeGone);
        // An address edit stays open and shows the server's error on Save
        setAddressDialog((dialog) =>
          dialog.entry ? dialog : closeGone(dialog)
        );
        setLoading(false);
      }

      // Sent on request and after a config save. A blank Mempool UI may be
      // omitted entirely; getExplorerUrl then follows the API endpoint.
      if (updatedState?.api) {
        setExplorerUrl(getExplorerUrl(updatedState, window.location.hostname));
      }

      // Update monitor settings if provided
      if (updatedState?.monitor) {
        Object.assign(defaultMonitorSettings, updatedState.monitor);
      }

    };

    socketIO.on("updateState", handleStateUpdate);

    // Add visibility change listener to request state update when page becomes visible
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        console.log("Page became visible, requesting state update...");
        socketIO.emit("requestState");
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Cleanup listeners on unmount
    return () => {
      socketIO.off("updateState", handleStateUpdate);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const handleAddCollection = () => {
    if (adding || !newCollection?.name?.trim()) return;
    const collectionName = newCollection.name.trim();
    if (collections[collectionName]) {
      setNotification({
        open: true,
        message: "Collection already exists",
        severity: "error",
      });
      return;
    }
    setAdding(true);
    // Set before emitting: the server pushes the new collection ahead of its
    // reply, and its row reads this state as it mounts
    setJustCreatedCollection(collectionName);
    socketIO.emit(
      "addCollection",
      {
        collectionName,
        extendedKeys: [],
        descriptors: [],
        addresses: [],
      },
      (response) => {
        setAdding(false);
        if (response.error) {
          setJustCreatedCollection(null);
          setNotification({
            open: true,
            message: response.error,
            severity: "error",
          });
        } else {
          setNewCollection(null);
        }
      }
    );
  };

  const handleDelete = useCallback(
    ({ address, collectionName, extendedKeyName, descriptorName, message }) => {
      if (message) {
        setDeleteDialog({
          open: true,
          address,
          collectionName,
          extendedKeyName,
          descriptorName,
          message,
        });
      } else if (collectionName) {
        setDeleteDialog({
          open: true,
          collectionName,
          address: null,
          extendedKeyName: null,
          descriptorName: null,
          message: `Delete collection "${collectionName}" and all its addresses?`,
        });
      }
    },
    []
  );

  // Only closes: the dialog keeps its text while it fades out
  const closeDeleteDialog = useCallback(
    () => setDeleteDialog((prev) => ({ ...prev, open: false })),
    []
  );

  const confirmDelete = useCallback(() => {
    if (deleting) return;
    setDeleting(true);
    const { address, collectionName, extendedKeyName, descriptorName } =
      deleteDialog;
    socketIO.emit(
      "delete",
      { address, collectionName, extendedKeyName, descriptorName },
      (response) => {
        setDeleting(false);
        if (response.error) {
          setNotification({
            open: true,
            message: response.error,
            severity: "error",
          });
        } else if (response.success) {
          // Only a collection delete names nothing inside the collection
          if (!address && !extendedKeyName && !descriptorName) {
            removeStoredExpandedState(collectionName);
          }
          setNotification({
            open: true,
            message: "Successfully deleted",
            severity: "success",
          });
        }
        // Close only the dialog that sent this request. If the user cancelled
        // and opened another, its state object differs, so leave it alone.
        setDeleteDialog((prev) =>
          prev === deleteDialog ? { ...prev, open: false } : prev
        );
      }
    );
  }, [deleteDialog, deleting]);

  const handleRenameCollection = useCallback((oldName, newName) => {
    // Copy before emitting: the server pushes the renamed collection ahead of
    // its reply, and the new row reads this state as it mounts. Never touch the
    // entry of a collection that already uses the new name.
    const expanded = getStoredExpandedState(oldName);
    const copied =
      !collectionsRef.current[newName] && typeof expanded === "boolean";
    if (copied) setStoredExpandedState(newName, expanded);

    pendingRenamesRef.current.add(newName);
    socketIO.emit("editCollection", { oldName, newName }, (response) => {
      pendingRenamesRef.current.delete(newName);
      if (response.error) {
        if (copied) removeStoredExpandedState(newName);
        setNotification({
          open: true,
          message: response.error,
          severity: "error",
        });
      } else {
        setNotification({
          open: true,
          message: "Collection renamed successfully",
          severity: "success",
        });
        removeStoredExpandedState(oldName);
      }
    });
  }, []);

  const handleSetCollectionNotify = useCallback((collectionName, chatId) => {
    socketIO.emit(
      "editCollection",
      { oldName: collectionName, notify: { chatId } },
      (response) => {
        if (response.error) {
          setNotification({
            open: true,
            message: response.error,
            severity: "error",
          });
        } else {
          setNotification({
            open: true,
            message: chatId
              ? "Collection notification chat ID saved"
              : "Collection notification chat ID cleared",
            severity: "success",
          });
        }
      }
    );
  }, []);

  // refresh all collections
  const handleRefresh = useCallback(() => {
    if (Object.keys(collectionsRef.current).length === 0) return;

    // A request that names nothing refreshes every collection
    socketIO.emit("refreshBalance", {}, (response) => {
      setNotification({
        open: true,
        message: response?.error || "Balance refresh queued",
        severity: response?.error ? "error" : "success",
      });
    });
  }, []);

  const handleCloseNotification = () => {
    setNotification((prev) => ({ ...prev, open: false }));
  };

  const handleExport = () => {
    const exportData = {
      collections: stripEphemeral(collections),
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bitwatch-collections.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    // Clear the input so picking the same file again fires a change event
    event.target.value = "";

    const reader = new FileReader();
    reader.onload = (e) => {
      let parseResult;
      try {
        parseResult = JSON.parse(e.target.result);
      } catch {
        setImportDialog({
          open: true,
          file: null,
          error: "This file is not valid JSON.",
        });
        return;
      }

      if (
        !parseResult ||
        !parseResult.collections ||
        typeof parseResult.collections !== "object" ||
        Array.isArray(parseResult.collections)
      ) {
        setImportDialog({
          open: true,
          file: null,
          error: "Invalid file format. Expected a collections object.",
        });
        return;
      }

      // Validate the structure of each collection
      for (const [name, collection] of Object.entries(
        parseResult.collections
      )) {
        if (
          !collection ||
          !Array.isArray(collection.addresses) ||
          [collection.extendedKeys, collection.descriptors].some(
            (list) => list != null && !Array.isArray(list)
          )
        ) {
          setImportDialog({
            open: true,
            file: null,
            error: `Invalid collection structure for ${name}`,
          });
          return;
        }
        for (const addr of collection.addresses) {
          if (!addr?.address || !addr.name || !addr.expect) {
            setImportDialog({
              open: true,
              file: null,
              error: `Invalid address structure in collection ${name}`,
            });
            return;
          }
        }
        if (collection.extendedKeys) {
          for (const extKey of collection.extendedKeys) {
            if (
              !extKey?.key ||
              !extKey.name ||
              !extKey.derivationPath ||
              !extKey.addresses
            ) {
              setImportDialog({
                open: true,
                file: null,
                error: `Invalid extended key structure in collection ${name}`,
              });
              return;
            }
          }
        }
      }

      setImportDialog({
        open: true,
        file: parseResult,
        error: null,
      });
    };

    reader.onerror = () => {
      setImportDialog({
        open: true,
        file: null,
        error: "Failed to read file.",
      });
    };

    reader.readAsText(file);
  };

  // Keeps its text while it fades out, as closeDeleteDialog does
  const closeImportDialog = () =>
    setImportDialog((prev) => ({ ...prev, open: false }));

  const confirmImport = () => {
    if (importing) return;
    setImporting(true);

    socketIO.emit("importCollections", importDialog.file, (response) => {
      setImporting(false);
      if (response.error) {
        setNotification({
          open: true,
          message: response.error,
          severity: "error",
        });
      } else {
        pruneStoredExpandedState(Object.keys(importDialog.file.collections));
        setNotification({
          open: true,
          message: "Collections imported successfully",
          severity: "success",
        });
      }
      // Close only the dialog that sent this request (see confirmDelete)
      setImportDialog((prev) =>
        prev === importDialog ? { ...prev, open: false } : prev
      );
    });
  };

  // Each takes the entry to edit, or none to add one
  const openAddressDialog = useCallback((collectionName, entry = null) => {
    setAddressDialog({ open: true, collectionName, entry });
  }, []);
  const openExtendedKeyDialog = useCallback((collectionName, entry = null) => {
    setExtendedKeyDialog({ open: true, collectionName, entry });
  }, []);
  const openDescriptorDialog = useCallback((collectionName, entry = null) => {
    setDescriptorDialog({ open: true, collectionName, entry });
  }, []);
  const openNotifyDialog = useCallback((collectionName, chatId) => {
    setNotifyDialog({ open: true, collectionName, chatId });
  }, []);

  // Resolves with the server response so the dialog can stay open and show the
  // error itself
  const saveFromDialog = (event, successMessage) => (collectionName, data) =>
    new Promise((resolve) => {
      socketIO.emit(event, { collectionName, ...data }, (response) => {
        if (!response.error) {
          setNotification({
            open: true,
            message: successMessage,
            severity: "success",
          });
        }
        resolve(response);
      });
    });

  const addAddress = saveFromDialog(
    "addAddress",
    "Address added successfully"
  );
  const saveEditedAddress = saveFromDialog(
    "editAddress",
    "Address updated successfully"
  );
  const handleSaveAddress = (data) => {
    const { collectionName, entry } = addressDialog;
    if (!entry) return addAddress(collectionName, data);
    // The record is named by what it was when Edit opened, never by typed text
    const { address, extendedKeyName, descriptorName } = entry;
    return saveEditedAddress(collectionName, {
      ...data,
      address,
      extendedKeyName,
      descriptorName,
    });
  };

  const addExtendedKey = saveFromDialog(
    "addExtendedKey",
    "Extended key added successfully"
  );
  const addDescriptor = saveFromDialog(
    "addDescriptor",
    "Descriptor added successfully"
  );
  const saveEditedDescriptor = saveFromDialog(
    "editDescriptor",
    "Descriptor updated successfully"
  );
  const saveEditedExtendedKey = saveFromDialog(
    "editExtendedKey",
    "Extended key updated successfully"
  );

  const handleToggleDisplayUnit = () => {
    const newDisplayBtc = !displayBtc;
    console.log("Setting display unit to:", newDisplayBtc);
    setDisplayBtc(newDisplayBtc);
    setStoredDisplayUnit(newDisplayBtc);
  };

  const displayUnitLabel = `Switch display unit to ${
    displayBtc ? "satoshis" : "BTC"
  }`;

  // Add loading state to the UI
  if (loading) {
    return (
      <div className="crystal-panel">
        <div className="watch-toolbar">
          <Title>Loading...</Title>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="crystal-panel">
        <div className="watch-toolbar">
          <Title>Watch List</Title>
          <div className="watch-actions">
            <button
              type="button"
              className="crystal-button"
              onClick={handleExport}
            >
              <FileDownloadIcon />
              Export
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              style={{ display: "none" }}
              id="import-file"
              onChange={handleImport}
            />
            <button
              type="button"
              className="crystal-button"
              onClick={() => importInputRef.current?.click()}
            >
              <FileUploadIcon />
              Import
            </button>
            <button
              type="button"
              className="crystal-button"
              data-testid="refresh-all-balances"
              onClick={handleRefresh}
            >
              <RefreshIcon />
              Refresh
            </button>
            <button
              type="button"
              className="crystal-button"
              onClick={handleToggleDisplayUnit}
              aria-label={displayUnitLabel}
              title={displayUnitLabel}
              data-testid="display-unit-toggle"
            >
              <span className="unit-icon">{displayBtc ? "sat" : "₿"}</span>
            </button>
            <button
              type="button"
              className="crystal-button crystal-button-primary"
              onClick={() => setNewCollection({ name: "" })}
              data-testid="new-collection-button"
              aria-label="New Collection"
            >
              <AddIcon />
              Collection
            </button>
          </div>
        </div>
        {newCollection && (
          <div className="watch-new-collection">
            <input
              type="text"
              className="crystal-input"
              value={newCollection.name}
              onChange={(e) =>
                setNewCollection({
                  ...newCollection,
                  name: e.target.value,
                })
              }
              aria-label="Collection Name"
              placeholder="Collection Name"
              onKeyDown={(e) => {
                if (e.key === "Enter" && newCollection.name.trim()) {
                  handleAddCollection();
                } else if (e.key === "Escape") {
                  setNewCollection(null);
                }
              }}
              autoFocus
            />
            <div className="crystal-flex crystal-gap-2">
              <button
                type="button"
                className="crystal-button crystal-button-primary"
                aria-label="Add Collection"
                onClick={handleAddCollection}
                disabled={adding || !newCollection.name.trim()}
              >
                Add
              </button>
              <button
                type="button"
                className="crystal-button crystal-button-danger"
                aria-label="Cancel Collection"
                onClick={() => setNewCollection(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="scrollable-container">
          <table className="crystal-table">
            <thead>
              <tr>
                {COLUMNS.map(({ field, label, testId }) => (
                  <th
                    key={field}
                    className="crystal-table-header"
                    aria-sort={
                      sortConfig.field === field
                        ? `${sortConfig.direction}ending`
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      className="crystal-sort-button"
                      data-testid={testId}
                      onClick={() => handleSort(field)}
                    >
                      {label}
                      <ArrowDownwardIcon />
                    </button>
                  </th>
                ))}
                <th className="crystal-table-header" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {sortedCollections.map(({ name, collection, totals }) => (
                <CollectionRow
                  key={name}
                  collectionName={name}
                  collection={collection}
                  totals={totals}
                  onDelete={handleDelete}
                  onAddAddress={openAddressDialog}
                  onAddExtendedKey={openExtendedKeyDialog}
                  onAddDescriptor={openDescriptorDialog}
                  onEditDescriptor={openDescriptorDialog}
                  onEditExtendedKey={openExtendedKeyDialog}
                  onRenameCollection={handleRenameCollection}
                  onNotify={openNotifyDialog}
                  onEditAddress={openAddressDialog}
                  displayBtc={displayBtc}
                  setNotification={setNotification}
                  autoShowAddForm={justCreatedCollection === name}
                  apiEndpoint={explorerUrl}
                />
              ))}
              {/* Rendered only after the first state arrives (see the loading gate) */}
              {Object.keys(collections).length === 0 && !newCollection && (
                <tr>
                  <td colSpan={5}>
                    <div
                      className="watch-message"
                      style={{ color: "var(--theme-accent)" }}
                    >
                      No collections yet. Click + Collection to add one, or use
                      Import to load a saved list.
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete confirmation dialog */}
      <Dialog
        open={deleteDialog.open}
        onClose={closeDeleteDialog}
        data-testid="delete-confirmation-dialog"
      >
        <DialogTitle>Confirm Delete</DialogTitle>
        <DialogContent>
          <p>{deleteDialog.message}</p>
        </DialogContent>
        <DialogActions>
          <button
            type="button"
            onClick={closeDeleteDialog}
            className="crystal-button"
            data-testid="delete-confirmation-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirmDelete}
            disabled={deleting}
            className="crystal-button crystal-button-danger"
            data-testid="delete-confirmation-confirm"
          >
            Delete
          </button>
        </DialogActions>
      </Dialog>

      {/* Import confirmation dialog */}
      <Dialog open={importDialog.open} onClose={closeImportDialog}>
        <DialogTitle>Import Collections</DialogTitle>
        <DialogContent>
          {importDialog.error ? (
            <Alert severity="error">{importDialog.error}</Alert>
          ) : (
            <p>
              This will overwrite all existing collections. Are you sure you
              want to continue?
            </p>
          )}
        </DialogContent>
        <DialogActions>
          <button
            type="button"
            onClick={closeImportDialog}
            className="crystal-button"
          >
            Cancel
          </button>
          {!importDialog.error && (
            <button
              type="button"
              onClick={confirmImport}
              disabled={importing}
              className="crystal-button crystal-button-danger"
            >
              Import
            </button>
          )}
        </DialogActions>
      </Dialog>

      <AddressDialog
        open={addressDialog.open}
        onClose={() => setAddressDialog(closed)}
        address={addressDialog.entry}
        onSave={handleSaveAddress}
      />
      <DerivedSetDialog
        kind="extendedKey"
        open={extendedKeyDialog.open}
        onClose={() => setExtendedKeyDialog(closed)}
        onSave={
          extendedKeyDialog.entry ? saveEditedExtendedKey : addExtendedKey
        }
        collectionName={extendedKeyDialog.collectionName}
        entry={extendedKeyDialog.entry}
      />
      <DerivedSetDialog
        kind="descriptor"
        open={descriptorDialog.open}
        onClose={() => setDescriptorDialog(closed)}
        onSave={
          descriptorDialog.entry ? saveEditedDescriptor : addDescriptor
        }
        collectionName={descriptorDialog.collectionName}
        entry={descriptorDialog.entry}
      />
      <NotifyDialog
        open={notifyDialog.open}
        onClose={() => setNotifyDialog(closed)}
        collectionName={notifyDialog.collectionName}
        chatId={notifyDialog.chatId}
        onSave={handleSetCollectionNotify}
      />

      <CrystalNotification
        open={notification.open}
        onClose={handleCloseNotification}
        message={notification.message}
        severity={notification.severity}
      />
    </>
  );
}
