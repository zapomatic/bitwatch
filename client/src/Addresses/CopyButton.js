import React, { useState } from "react";
import { Tooltip } from "@mui/material";
import IconButtonStyled from "../components/IconButtonStyled";
import { ContentCopy as ContentCopyIcon } from "../components/icons.js";
import copyWithFallback from "../utils/copyToClipboard";
import { ADDRESS_COPY_TIMEOUT } from "../config";

const CopyButton = ({ value, setNotification, tooltip, label, testId }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const successful = await copyWithFallback(value);
    if (successful) {
      setCopied(true);
      setTimeout(() => setCopied(false), ADDRESS_COPY_TIMEOUT);
      setNotification({
        open: true,
        message: "Copied to clipboard",
        severity: "success",
      });
    }
  };

  return (
    <Tooltip title={copied ? "Copied!" : tooltip}>
      <IconButtonStyled
        size="small"
        onClick={handleCopy}
        icon={<ContentCopyIcon fontSize="small" />}
        data-testid={testId}
        aria-label={label}
      />
    </Tooltip>
  );
};

export default CopyButton;
