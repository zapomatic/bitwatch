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
  Autocomplete,
  Typography,
} from "@mui/material";
import MonitorSettings from "../components/MonitorSettings";
import SubmitForm from "../components/SubmitForm";
import useOpeningKey from "./useOpeningKey";
import { DEFAULT_EXTENDED_KEY_FORM } from "../config";
import { countFields, parseCounts } from "./countFields";

const DERIVATION_PATH_OPTIONS = [
  {
    path: "m/0",
    label: "Receive addresses. A plain xpub gives legacy 1… addresses. For a SegWit or Taproot wallet, choose the matching path below.",
  },
  {
    path: "m/1",
    label: "Change addresses. A plain xpub gives legacy 1… addresses. For a SegWit or Taproot wallet, choose the matching path below.",
  },
  { path: "m/44'/0'/0'/0", label: "BIP44 legacy receive" },
  { path: "m/44'/0'/0'/1", label: "BIP44 legacy change" },
  { path: "m/49'/0'/0'/0", label: "BIP49 wrapped SegWit receive" },
  { path: "m/49'/0'/0'/1", label: "BIP49 wrapped SegWit change" },
  { path: "m/84'/0'/0'/0", label: "BIP84 native SegWit receive" },
  { path: "m/84'/0'/0'/1", label: "BIP84 native SegWit change" },
  { path: "m/86'/0'/0'/0", label: "BIP86 Taproot receive" },
  { path: "m/86'/0'/0'/1", label: "BIP86 Taproot change" },
];

// Paths that set the address type of a plain xpub. Matches getAddressType on the
// server, which falls back to legacy addresses for any other path.
const BIP_PURPOSE_PATH = /^m\/(44|49|84|86)(?:['h])?(?:\/|$)/i;

const initialForm = (extendedKey) =>
  extendedKey
    ? {
        name: extendedKey.name,
        key: extendedKey.key,
        derivationPath: extendedKey.derivationPath,
        ...countFields(extendedKey),
        monitor: extendedKey.monitor || {
          ...DEFAULT_EXTENDED_KEY_FORM.monitor,
        },
        notify: extendedKey.notify || { chatId: "" },
      }
    : {
        name: "",
        key: "",
        derivationPath: "",
        ...countFields(),
        monitor: { ...DEFAULT_EXTENDED_KEY_FORM.monitor },
        notify: { chatId: "" },
      };

// Mounted anew on each opening, so it starts from the entry being edited (or
// the defaults), and later server updates leave the typed values alone
const ExtendedKeyForm = ({ onClose, onSave, collectionName, extendedKey }) => {
  const [formData, setFormData] = useState(() => initialForm(extendedKey));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pathsOpen, setPathsOpen] = useState(false);

  const handleChange = (field, value) => {
    setFormData((prev) => {
      const newData = {
        ...prev,
        [field]: value,
      };

      if (field === "key" && value && !prev.derivationPath) {
        // default to "m/0"
        newData.derivationPath = "m/0";
      }

      return newData;
    });
    setError("");
  };

  const handleSubmit = async () => {
    if (saving) return;
    // Pasted values often carry spaces or newlines
    const values = {
      ...formData,
      name: formData.name?.trim(),
      key: formData.key?.trim(),
      derivationPath: formData.derivationPath?.trim(),
    };
    // Ensure all required fields are present
    if (!values.name || !values.key || !values.derivationPath) {
      setError("Name, key, and derivation path are required");
      return;
    }
    const { counts, error: countError } = parseCounts(values);
    if (countError) {
      setError(countError);
      return;
    }
    const payload = { ...values, ...counts };

    setSaving(true);
    const result = await onSave(
      collectionName,
      extendedKey ? { ...payload, originalName: extendedKey.name } : payload
    );
    setSaving(false);
    if (result?.error) {
      setError(result.error.toString());
      return;
    }
    onClose();
  };

  const path = formData.derivationPath?.trim();
  const givesLegacyAddresses =
    path &&
    formData.key?.trim().startsWith("xpub") &&
    !BIP_PURPOSE_PATH.test(path);

  return (
    <SubmitForm onSubmit={handleSubmit}>
      <DialogTitle id="extended-key-dialog-title">
        {extendedKey ? "Edit Extended Key" : "Add Extended Key"}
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
                helperText="A friendly name for this extended key"
                fullWidth
                inputProps={{
                  "data-testid": "extended-key-name-input",
                  "aria-label": "Extended key name",
                }}
              />
            </Grid>
            <Grid item xs={12} sx={{ width: "100%" }}>
              <TextField
                label="Extended Key"
                name="key"
                value={formData.key}
                onChange={(e) => handleChange("key", e.target.value)}
                helperText="The extended public key (xpub, ypub, zpub). For hardened BIP paths, use the xpub already derived to that account."
                fullWidth
                inputProps={{
                  "data-testid": "extended-key-key-input",
                  "aria-label": "Extended public key",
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
              <Autocomplete
                options={DERIVATION_PATH_OPTIONS}
                value={formData.derivationPath}
                onChange={(event, newValue) => {
                  // Handle both string input and option selection
                  const path =
                    typeof newValue === "string"
                      ? newValue
                      : newValue?.path || "";
                  handleChange("derivationPath", path);
                }}
                onInputChange={(event, newInputValue, reason) => {
                  // "reset" fires when the saved value is loaded into the
                  // field (e.g. opening Edit); it must not overwrite the form.
                  // "input" (typing) and "clear" (X button) still update it.
                  if (reason === "reset") return;
                  handleChange("derivationPath", newInputValue);
                }}
                open={pathsOpen}
                onOpen={() => setPathsOpen(true)}
                onClose={() => setPathsOpen(false)}
                onKeyDown={(e) => {
                  // While the list shows, Enter settles the path instead of
                  // saving. MUI does that only for a highlighted option. The
                  // attribute is false when no option matches what was typed.
                  if (
                    e.key === "Enter" &&
                    e.target.getAttribute("aria-expanded") === "true"
                  ) {
                    e.preventDefault();
                    setPathsOpen(false);
                  }
                }}
                freeSolo
                forcePopupIcon
                getOptionLabel={(option) => {
                  if (typeof option === "string") return option;
                  return option.path;
                }}
                renderOption={(props, option) => (
                  <li {...props}>
                    <Box sx={{ display: "flex", flexDirection: "column" }}>
                      <Typography variant="body1">{option.path}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {option.label}
                      </Typography>
                    </Box>
                  </li>
                )}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Derivation Path"
                    helperText={
                      <>
                        Pick your wallet's receive or change path, for example
                        m/84'/0'/0'/0 for native SegWit. Then check that the
                        first address matches your wallet's first address on
                        that path.
                        {givesLegacyAddresses && (
                          <>
                            {" "}
                            A plain xpub with a path other than m/44, m/49,
                            m/84, or m/86 gives legacy 1… addresses.
                          </>
                        )}
                      </>
                    }
                    fullWidth
                    inputProps={{
                      ...params.inputProps,
                      "data-testid": "extended-key-path-input",
                      "aria-label": "Derivation path",
                    }}
                  />
                )}
              />
            </Box>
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
                  "data-testid": "extended-key-gap-input",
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
                  "data-testid": "extended-key-initial-input",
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
                  "data-testid": "extended-key-skip-input",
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
          {extendedKey && (
            <Typography variant="caption" color="text.secondary">
              Changing these settings updates all existing derived addresses for
              this extended key.
            </Typography>
          )}
          <TextField
            label="Notification Chat ID (optional)"
            value={formData.notify?.chatId || ""}
            onChange={(e) =>
              setFormData({ ...formData, notify: { chatId: e.target.value } })
            }
            helperText="Telegram chat ID to alert for addresses derived from this key. Leave blank to use the collection or global default. The recipient must send /start to your bot first."
            fullWidth
            inputProps={{
              "data-testid": "extended-key-notify-chatid-input",
              "aria-label": "Extended key notification chat ID",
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
          data-testid="extended-key-cancel-button"
          aria-label="Cancel extended key dialog"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="contained"
          disabled={saving}
          data-testid="extended-key-submit-button"
          aria-label={extendedKey ? "Save extended key" : "Add extended key"}
        >
          {extendedKey ? "Save" : "Add"}
        </Button>
      </DialogActions>
    </SubmitForm>
  );
};

const ExtendedKeyDialog = ({ open, ...formProps }) => {
  const openingKey = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      onClose={formProps.onClose}
      aria-labelledby="extended-key-dialog-title"
      data-testid="extended-key-dialog"
      maxWidth="sm"
      fullWidth
    >
      <ExtendedKeyForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default ExtendedKeyDialog;
