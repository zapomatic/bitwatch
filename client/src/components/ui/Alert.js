import React from "react";
import {
  CheckCircle,
  Close,
  ErrorOutline,
  InfoOutline,
  Warning,
} from "../icons.js";

const ICONS = {
  success: CheckCircle,
  info: InfoOutline,
  warning: Warning,
  error: ErrorOutline,
};

const Alert = ({ severity, onClose, children, ...props }) => {
  const Icon = ICONS[severity];
  return (
    <div
      role="alert"
      data-severity={severity}
      className="crystal-alert"
      {...props}
    >
      <Icon className="crystal-alert-icon" />
      <div className="crystal-alert-message">{children}</div>
      {onClose && (
        <button
          type="button"
          className="crystal-round-button"
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <Close />
        </button>
      )}
    </div>
  );
};

export default Alert;
