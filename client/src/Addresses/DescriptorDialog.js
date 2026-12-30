import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Alert,
  Grid,
  Typography,
} from "@mui/material";
import MonitorSettings from "../components/MonitorSettings";
import SubmitForm from "../components/SubmitForm";
import useOpeningKey from "./useOpeningKey";
import { DEFAULT_DESCRIPTOR_FORM } from "../config";
import { countFields, parseCounts } from "./countFields";

const initialForm = (descriptor) =>
  descriptor
    ? {
        name: descriptor.name,
        descriptor: descriptor.descriptor,
        ...countFields(descriptor),
        monitor: descriptor.monitor || { ...DEFAULT_DESCRIPTOR_FORM.monitor },
        notify: descriptor.notify || { chatId: "" },
      }
    : {
        ...DEFAULT_DESCRIPTOR_FORM,
        ...countFields(),
        monitor: { ...DEFAULT_DESCRIPTOR_FORM.monitor },
        notify: { chatId: "" },
      };

// Mounted anew on each opening, so it starts from the entry being edited (or
// the defaults), and later server updates leave the typed values alone
const DescriptorForm = ({ onClose, onSave, collectionName, descriptor }) => {
  const [formData, setFormData] = useState(() => initialForm(descriptor));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError("");
  };

  const handleSubmit = async () => {
    if (saving) return;
    // Pasted values often carry spaces or newlines
    const values = {
      ...formData,
      name: formData.name?.trim(),
      descriptor: formData.descriptor?.trim(),
    };
    if (!values.name || !values.descriptor) {
      setError("Name and descriptor are required");
      return;
    }
    const { counts, error: countError } = parseCounts(values);
    if (countError) {
      setError(countError);
      return;
    }
    const payload = descriptor
      ? { ...values, ...counts, originalName: descriptor.name }
      : { ...values, ...counts };
    setSaving(true);
    const result = await onSave(collectionName, payload);
    setSaving(false);
    if (result?.error) {
      setError(result.error.toString());
      return;
    }
    onClose();
  };

  return (
    <SubmitForm onSubmit={handleSubmit}>
      <DialogTitle id="descriptor-dialog-title">
        {descriptor ? "Edit Descriptor" : "Add Descriptor"}
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>
          <Grid container spacing={2}>
            <Grid item xs={12} sx={{ width: "100%" }}>
              <TextField
                label="Name"
                name="name"
                value={formData.name}
                onChange={(e) => handleChange("name", e.target.value)}
                helperText="A friendly name for this descriptor"
                fullWidth
                inputProps={{
                  "data-testid": "descriptor-name-input",
                  "aria-label": "Descriptor name",
                }}
              />
            </Grid>
            <Grid item xs={12} sx={{ width: "100%" }}>
              <TextField
                label="Descriptor"
                name="descriptor"
                value={formData.descriptor}
                onChange={(e) => handleChange("descriptor", e.target.value)}
                helperText="The descriptor string (e.g., pkh(xpub.../0/*)). A checksum at the end is fine."
                fullWidth
                inputProps={{
                  "data-testid": "descriptor-input",
                  "aria-label": "Descriptor",
                }}
              />
            </Grid>
          </Grid>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                md: "repeat(2, 1fr)",
              },
              gap: 2,
            }}
          >
            <Box>
              <TextField
                label="Gap Limit"
                name="gapLimit"
                value={formData.gapLimit}
                onChange={(e) => handleChange("gapLimit", e.target.value)}
                type="number"
                helperText="Number of unused addresses before stopping derivation"
                fullWidth
                inputProps={{
                  min: 0,
                  "data-testid": "descriptor-gap-input",
                  "aria-label": "Gap limit",
                }}
              />
            </Box>
            <Box>
              <TextField
                label="Initial Addresses"
                name="initialAddresses"
                value={formData.initialAddresses}
                onChange={(e) =>
                  handleChange("initialAddresses", e.target.value)
                }
                type="number"
                helperText="Number of addresses to derive initially"
                fullWidth
                inputProps={{
                  min: 1,
                  "data-testid": "descriptor-initial-input",
                  "aria-label": "Initial addresses",
                }}
              />
            </Box>
            <Box>
              <TextField
                label="Skip"
                name="skip"
                value={formData.skip}
                onChange={(e) => handleChange("skip", e.target.value)}
                type="number"
                helperText="Number of addresses to skip before starting derivation"
                fullWidth
                inputProps={{
                  min: 0,
                  "data-testid": "descriptor-skip-input",
                  "aria-label": "Skip addresses",
                }}
              />
            </Box>
          </Box>
          <MonitorSettings
            value={formData.monitor || {}}
            onChange={(newMonitor) =>
              setFormData({
                ...formData,
                monitor: newMonitor,
              })
            }
            title="Default Monitoring Settings"
          />
          {descriptor && (
            <Typography variant="caption" color="text.secondary">
              Changing these settings updates all existing derived addresses for
              this descriptor.
            </Typography>
          )}
          <TextField
            label="Notification Chat ID (optional)"
            value={formData.notify?.chatId || ""}
            onChange={(e) =>
              setFormData({ ...formData, notify: { chatId: e.target.value } })
            }
            helperText="Telegram chat ID to alert for addresses derived from this descriptor. Leave blank to use the collection or global default. The recipient must send /start to your bot first."
            fullWidth
            inputProps={{
              "data-testid": "descriptor-notify-chatid-input",
              "aria-label": "Descriptor notification chat ID",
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
          data-testid="descriptor-cancel-button"
          aria-label="Cancel descriptor dialog"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="contained"
          disabled={saving}
          data-testid="descriptor-submit-button"
          aria-label={descriptor ? "Save descriptor" : "Add descriptor"}
        >
          {descriptor ? "Save" : "Add"}
        </Button>
      </DialogActions>
    </SubmitForm>
  );
};

const DescriptorDialog = ({ open, ...formProps }) => {
  const openingKey = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      onClose={formProps.onClose}
      aria-labelledby="descriptor-dialog-title"
      data-testid="descriptor-dialog"
      maxWidth="sm"
      fullWidth
    >
      <DescriptorForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default DescriptorDialog;
