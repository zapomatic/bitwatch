import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "../components/ui/Dialog.js";
import TextField from "../components/ui/TextField.js";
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
        <TextField
          label="Notification Chat ID (optional)"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          helperText="Telegram chat ID to alert for this collection. Leave blank to use the global default. Extended keys, descriptors, and individual addresses can override this. The recipient must send /start to your bot first."
          data-testid={`${collectionName}-notify-chatid-input`}
          aria-label="Collection notification chat ID"
        />
      </DialogContent>
      <DialogActions>
        <button
          type="button"
          className="crystal-button"
          onClick={onClose}
          data-testid={`${collectionName}-notify-cancel`}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="crystal-button crystal-button-primary"
          data-testid={`${collectionName}-notify-save`}
        >
          Save
        </button>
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
      size="xs"
      data-testid={`${formProps.collectionName}-notify-dialog`}
    >
      <NotifyForm key={openingKey} {...formProps} />
    </Dialog>
  );
};

export default NotifyDialog;
