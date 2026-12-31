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
import useDialogSubmit from "./useDialogSubmit";
import { defaultMonitorSettings } from "../config";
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

// Wording, field name and test id prefix for the two kinds of derived address set
const KINDS = {
  extendedKey: {
    testId: "extended-key",
    noun: "extended key",
    title: "Extended key",
    heading: "Extended Key",
    shortNoun: "key",
    field: "key",
    fieldHelperText:
      "The extended public key (xpub, ypub, zpub). For hardened BIP paths, use the xpub already derived to that account.",
    fieldTestId: "extended-key-key-input",
    fieldAriaLabel: "Extended public key",
    requiredError: "Name, key, and derivation path are required",
    hasDerivationPath: true,
  },
  descriptor: {
    testId: "descriptor",
    noun: "descriptor",
    title: "Descriptor",
    heading: "Descriptor",
    shortNoun: "descriptor",
    field: "descriptor",
    fieldHelperText:
      "The descriptor string (e.g., pkh(xpub.../0/*)). A checksum at the end is fine.",
    fieldTestId: "descriptor-input",
    fieldAriaLabel: "Descriptor",
    requiredError: "Name and descriptor are required",
    hasDerivationPath: false,
  },
};

const initialForm = ({ field, hasDerivationPath }, entry) => ({
  name: entry ? entry.name : "",
  [field]: entry ? entry[field] : "",
  ...(hasDerivationPath && {
    derivationPath: entry ? entry.derivationPath : "",
  }),
  ...countFields(entry),
  monitor: entry?.monitor || { ...defaultMonitorSettings },
  notify: entry?.notify || { chatId: "" },
});

// Mounted anew on each opening, so it starts from the entry being edited (or
// the defaults), and later server updates leave the typed values alone
const DerivedSetForm = ({ onClose, onSave, collectionName, kind, entry }) => {
  const config = KINDS[kind];
  const { testId, noun, title, field, hasDerivationPath } = config;
  const [formData, setFormData] = useState(() => initialForm(config, entry));
  const { saving, error, setError, submit } = useDialogSubmit(onClose);
  const [pathsOpen, setPathsOpen] = useState(false);

  const handleChange = (name, value) => {
    setFormData((prev) => {
      const newData = {
        ...prev,
        [name]: value,
      };

      if (name === "key" && value && !prev.derivationPath) {
        // default to "m/0" (only extended keys have a "key" field)
        newData.derivationPath = "m/0";
      }

      return newData;
    });
    setError("");
  };

  const handleSubmit = () => {
    // Pasted values often carry spaces or newlines
    const values = {
      ...formData,
      name: formData.name?.trim(),
      [field]: formData[field]?.trim(),
      ...(hasDerivationPath && {
        derivationPath: formData.derivationPath?.trim(),
      }),
    };
    if (
      !values.name ||
      !values[field] ||
      (hasDerivationPath && !values.derivationPath)
    ) {
      setError(config.requiredError);
      return;
    }
    const { counts, error: countError } = parseCounts(values);
    if (countError) {
      setError(countError);
      return;
    }
    const payload = { ...values, ...counts };

    submit(() =>
      onSave(
        collectionName,
        entry ? { ...payload, originalName: entry.name } : payload
      )
    );
  };

  const path = formData.derivationPath?.trim();
  const givesLegacyAddresses =
    path &&
    formData.key?.trim().startsWith("xpub") &&
    !BIP_PURPOSE_PATH.test(path);

  return (
    <SubmitForm onSubmit={handleSubmit}>
      <DialogTitle id={`${testId}-dialog-title`}>
        {`${entry ? "Edit" : "Add"} ${config.heading}`}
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
                helperText={`A friendly name for this ${noun}`}
                fullWidth
                inputProps={{
                  "data-testid": `${testId}-name-input`,
                  "aria-label": `${title} name`,
                }}
              />
            </Grid>
            <Grid item xs={12} sx={{ width: "100%" }}>
              <TextField
                label={config.heading}
                name={field}
                value={formData[field]}
                onChange={(e) => handleChange(field, e.target.value)}
                helperText={config.fieldHelperText}
                fullWidth
                inputProps={{
                  "data-testid": config.fieldTestId,
                  "aria-label": config.fieldAriaLabel,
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
            {hasDerivationPath && (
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
            )}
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
                  "data-testid": `${testId}-gap-input`,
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
                  "data-testid": `${testId}-initial-input`,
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
                  "data-testid": `${testId}-skip-input`,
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
          {entry && (
            <Typography variant="caption" color="text.secondary">
              {`Changing these settings updates all existing derived addresses for this ${noun}.`}
            </Typography>
          )}
          <TextField
            label="Notification Chat ID (optional)"
            value={formData.notify?.chatId || ""}
            onChange={(e) =>
              setFormData({ ...formData, notify: { chatId: e.target.value } })
            }
            helperText={`Telegram chat ID to alert for addresses derived from this ${config.shortNoun}. Leave blank to use the collection or global default. The recipient must send /start to your bot first.`}
            fullWidth
            inputProps={{
              "data-testid": `${testId}-notify-chatid-input`,
              "aria-label": `${title} notification chat ID`,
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
          data-testid={`${testId}-cancel-button`}
          aria-label={`Cancel ${noun} dialog`}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="contained"
          disabled={saving}
          data-testid={`${testId}-submit-button`}
          aria-label={`${entry ? "Save" : "Add"} ${noun}`}
        >
          {entry ? "Save" : "Add"}
        </Button>
      </DialogActions>
    </SubmitForm>
  );
};

const DerivedSetDialog = ({ open, ...formProps }) => {
  const openingKey = useOpeningKey(open);
  const { testId } = KINDS[formProps.kind];
  return (
    <Dialog
      open={open}
      onClose={formProps.onClose}
      aria-labelledby={`${testId}-dialog-title`}
      data-testid={`${testId}-dialog`}
      maxWidth="sm"
      fullWidth
    >
      <DerivedSetForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default DerivedSetDialog;
