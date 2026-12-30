import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  FormControlLabel,
  Switch,
  Typography,
  Alert,
} from "@mui/material";
import MonitorSettings from "../components/MonitorSettings";
import SubmitForm from "../components/SubmitForm";
import { DEFAULT_ADDRESS_FORM } from "../config";

const AddressDialog = ({ open, onClose, address, onSave }) => {
  const [formData, setFormData] = useState({
    ...DEFAULT_ADDRESS_FORM,
    trackWebsocket: false,
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setError(null);
    if (address) {
      setFormData({
        ...DEFAULT_ADDRESS_FORM,
        ...address,
        trackWebsocket: Boolean(address.trackWebsocket),
        monitor: {
          ...DEFAULT_ADDRESS_FORM.monitor,
          ...(address.monitor || {}),
        },
      });
    } else {
      setFormData({
        ...DEFAULT_ADDRESS_FORM,
        trackWebsocket: false,
        monitor: { ...DEFAULT_ADDRESS_FORM.monitor },
      });
    }
  }, [address, open]);

  // Stays open with the server's message on error; closes only on success
  const handleSave = async () => {
    const name = formData.name?.trim();
    const addressValue = formData.address?.trim();
    if (!name || !addressValue) {
      setError("Name and address are required");
      return;
    }
    setError(null);
    setSaving(true);
    const response = await onSave({
      ...formData,
      name,
      address: addressValue, // Ensure address is passed as unique identifier
      trackWebsocket: formData.trackWebsocket, // Ensure trackWebsocket is explicitly included
    });
    setSaving(false);
    if (response?.error) {
      setError(response.error);
      return;
    }
    onClose();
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
    <Dialog
      open={open}
      onClose={onClose}
      TransitionProps={{
        timeout: 300,
      }}
      data-testid="address-dialog"
    >
      <SubmitForm onSubmit={handleSave}>
        <DialogTitle>{address ? "Edit Address" : "Add Address"}</DialogTitle>
        <DialogContent>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>
            <TextField
              autoFocus
              label="Name"
              value={formData.name}
              onChange={(e) => handleFormChange("name", e.target.value)}
              helperText="A friendly name for this address"
              fullWidth
              inputProps={{
                "data-testid": "address-name-input",
                "aria-label": "Address name",
              }}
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
              fullWidth
              inputProps={{
                "data-testid": "address-input",
                "aria-label": "Bitcoin address",
              }}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={Boolean(formData.trackWebsocket)}
                  onChange={(e) =>
                    handleFormChange("trackWebsocket", e.target.checked)
                  }
                  data-testid="track-websocket-switch"
                />
              }
              label={
                <Box>
                  <Typography variant="body2">Track with WebSocket</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Off by default. Re-checks this address as soon as Mempool
                    reports a transaction. A server may allow only one live
                    address; the others update on the regular check.
                  </Typography>
                </Box>
              }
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
              fullWidth
              inputProps={{
                "data-testid": "address-notify-chatid-input",
                "aria-label": "Address notification chat ID",
              }}
            />
          </Box>
        </DialogContent>
        {error && (
          <Alert severity="error" sx={{ mx: 3, mt: 1, flexShrink: 0 }}>
            {error}
          </Alert>
        )}
        <DialogActions>
          <Button
            onClick={onClose}
            aria-label="Cancel address dialog"
            data-testid="address-dialog-cancel"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={saving}
            aria-label="Save address"
            data-testid="address-dialog-save"
          >
            Save
          </Button>
        </DialogActions>
      </SubmitForm>
    </Dialog>
  );
};

export default AddressDialog;
