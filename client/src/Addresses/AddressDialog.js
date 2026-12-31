import React, { useState } from "react";
import Alert from "../components/ui/Alert.js";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "../components/ui/Dialog.js";
import Switch from "../components/ui/Switch.js";
import TextField from "../components/ui/TextField.js";
import MonitorSettings from "../components/MonitorSettings";
import SubmitForm from "../components/SubmitForm";
import useOpeningKey from "./useOpeningKey";
import useDialogSubmit from "./useDialogSubmit";
import { DEFAULT_ADDRESS_FORM } from "../config";

const initialForm = (address) => ({
  ...DEFAULT_ADDRESS_FORM,
  ...address,
  trackWebsocket: Boolean(address?.trackWebsocket),
  monitor: {
    ...DEFAULT_ADDRESS_FORM.monitor,
    ...(address?.monitor || {}),
  },
});

// Mounted anew on each opening, so it starts from the entry being edited (or
// the defaults), and later server updates leave the typed values alone
const AddressForm = ({ onClose, address, onSave }) => {
  const [formData, setFormData] = useState(() => initialForm(address));
  const { saving, error, setError, submit } = useDialogSubmit(onClose);

  const handleSave = () => {
    const name = formData.name?.trim();
    const addressValue = formData.address?.trim();
    if (!name || !addressValue) {
      setError("Name and address are required");
      return;
    }
    // Only what the server reads: an edited record also carries balances
    const { monitor, trackWebsocket, notify } = formData;
    submit(() =>
      onSave({
        name,
        address: addressValue,
        monitor,
        trackWebsocket,
        notify,
      })
    );
  };

  const handleFormChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  // Same order as resolveNotifyChatId on the server
  const inheritedFrom = address?.extendedKeyName
    ? "extended key, collection, or global"
    : address?.descriptorName
    ? "descriptor, collection, or global"
    : "collection or global";

  return (
    <SubmitForm onSubmit={handleSave}>
      <DialogTitle>{address ? "Edit Address" : "Add Address"}</DialogTitle>
      <DialogContent>
        <div className="crystal-dialog-fields">
          <TextField
            label="Name"
            value={formData.name}
            onChange={(e) => handleFormChange("name", e.target.value)}
            helperText="A friendly name for this address"
            data-testid="address-name-input"
            aria-label="Address name"
          />
          <TextField
            label="Address"
            value={formData.address}
            onChange={(e) => handleFormChange("address", e.target.value)}
            disabled={Boolean(address)}
            helperText={
              address
                ? "To change the address, delete and re-add it."
                : "The single address to watch (bc1..., 1..., 3..., etc.)"
            }
            data-testid="address-input"
            aria-label="Bitcoin address"
          />
          <Switch
            label={
              <>
                Track with WebSocket
                <span className="crystal-caption" style={{ display: "block" }}>
                  Off by default. Re-checks this address as soon as Mempool
                  reports a transaction. A server may allow only one live
                  address; the others update on the regular check.
                </span>
              </>
            }
            checked={formData.trackWebsocket}
            onChange={(e) =>
              handleFormChange("trackWebsocket", e.target.checked)
            }
            data-testid="track-websocket-switch"
          />
          <MonitorSettings
            value={formData.monitor || {}}
            onChange={(newMonitor) =>
              setFormData({
                ...formData,
                monitor: newMonitor,
              })
            }
          />
          <TextField
            label="Notification Chat ID (optional)"
            value={formData.notify?.chatId || ""}
            onChange={(e) =>
              handleFormChange("notify", { chatId: e.target.value })
            }
            helperText={`Telegram chat ID to alert for this address. Leave blank to use the ${inheritedFrom} default. The recipient must send /start to your bot first.`}
            data-testid="address-notify-chatid-input"
            aria-label="Address notification chat ID"
          />
        </div>
      </DialogContent>
      {error && <Alert severity="error">{error}</Alert>}
      <DialogActions>
        <button
          type="button"
          className="crystal-button"
          onClick={onClose}
          aria-label="Cancel address dialog"
          data-testid="address-dialog-cancel"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="crystal-button crystal-button-primary"
          disabled={saving}
          aria-label="Save address"
          data-testid="address-dialog-save"
        >
          Save
        </button>
      </DialogActions>
    </SubmitForm>
  );
};

const AddressDialog = ({ open, ...formProps }) => {
  const openingKey = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      onClose={formProps.onClose}
      fullWidth
      data-testid="address-dialog"
    >
      <AddressForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default AddressDialog;
