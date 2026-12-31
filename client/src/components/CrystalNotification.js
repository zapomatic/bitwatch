import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Alert from "./ui/Alert.js";

const HIDE_AFTER = 6000;

const Notification = ({ onClose, message, severity, testId }) => {
  const ref = useRef(null);
  // Not while it is being read, or while the window is in the background
  const [paused, setPaused] = useState(false);
  const pause = () => setPaused(true);
  const resume = () => setPaused(false);

  // The page passes a new function each time it renders, which must not start
  // the timer again
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  // In the top layer, so that an open dialog does not cover it
  useLayoutEffect(() => {
    ref.current.showPopover?.();
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => close.current(), HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [paused]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Then it is for the dialog
      if (document.querySelector("dialog[open]")) return;
      close.current();
    };
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
    };
  }, []);

  return (
    <div
      ref={ref}
      popover="manual"
      className="crystal-notification"
      onPointerEnter={pause}
      onPointerLeave={resume}
      onFocus={pause}
      onBlur={resume}
    >
      <Alert severity={severity} onClose={onClose} data-testid={testId}>
        {message}
      </Alert>
    </div>
  );
};

// A new message mounts anew, so it gets the full time
const CrystalNotification = ({
  open,
  onClose,
  message,
  severity = "info",
  testId = "notification",
}) =>
  open ? (
    <Notification
      key={`${severity}:${message}`}
      onClose={onClose}
      message={message}
      severity={severity}
      testId={testId}
    />
  ) : null;

export default CrystalNotification;
