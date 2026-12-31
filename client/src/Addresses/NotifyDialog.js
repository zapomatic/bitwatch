import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
} from "@mui/material";
import SubmitForm from "../components/SubmitForm";
import useOpeningKey from "./useOpeningKey";

// Mounted anew on each opening, so it starts from the stored chat ID
const NotifyForm = ({ onClose, collectionName, chatId, onSave }) => {
  const [value, setValue] = useState(chatId);

  const handleSave = () => {
    onSave(collectionName, value.trim());
    onClose();
  };

  return (
    <SubmitForm onSubmit={handleSave}>
      <DialogTitle>Collection Notification Chat ID</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 2 }}>
          <TextField
            autoFocus
            label="Notification Chat ID (optional)"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            helperText="Telegram chat ID to alert for this collection. Leave blank to use the global default. Extended keys, descriptors, and individual addresses can override this. The recipient must send /start to your bot first."
            fullWidth
            inputProps={{
              "data-testid": `${collectionName}-notify-chatid-input`,
              "aria-label": "Collection notification chat ID",
            }}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={onClose}
          data-testid={`${collectionName}-notify-cancel`}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="contained"
          data-testid={`${collectionName}-notify-save`}
        >
          Save
        </Button>
      </DialogActions>
    </SubmitForm>
  );
};

const NotifyDialog = ({ open, ...formProps }) => {
  const openingKey = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      onClose={formProps.onClose}
      maxWidth="xs"
      fullWidth
      data-testid={`${formProps.collectionName}-notify-dialog`}
    >
      <NotifyForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default NotifyDialog;
