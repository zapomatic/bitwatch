import React, { cloneElement, useEffect, useId, useRef, useState } from "react";
import Popup from "./Popup.js";

// Touch screens have no hover, so holding a finger down shows it for a while
const TOUCH_HOLD = 700;
const TOUCH_LINGER = 1500;

// Shows `title` while its one child is hovered, focused from the keyboard or
// held. The child names itself, for example with aria-label. With
// `describeChild` the title is extra detail, so it is read out as well.
const Tooltip = ({ title, describeChild = false, children }) => {
  const id = useId();
  const anchor = useRef(null);
  const timer = useRef(null);
  const [open, setOpen] = useState(false);

  // Replaces a change that is still waiting
  const change = (next, delay = 0) => {
    clearTimeout(timer.current);
    if (delay) timer.current = setTimeout(setOpen, delay, next);
    else setOpen(next);
  };
  const show = (e, delay) => {
    anchor.current = e.currentTarget;
    change(true, delay);
  };
  const isTouch = (e) => e.pointerType === "touch";
  const release = (e) => isTouch(e) && change(false, open ? TOUCH_LINGER : 0);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      // Closes only the tooltip, not the dialog or notification behind it
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  const hover = {
    onPointerEnter: (e) => !isTouch(e) && show(e),
    onPointerLeave: (e) => !isTouch(e) && change(false),
  };

  return (
    <>
      {cloneElement(children, {
        ...hover,
        onPointerDown: (e) => isTouch(e) && show(e, TOUCH_HOLD),
        onPointerUp: release,
        onPointerCancel: release,
        // Not for a click, which focuses a button as well
        onFocus: (e) => e.currentTarget.matches(":focus-visible") && show(e),
        onBlur: () => change(false),
        ...(describeChild && {
          // The browser's own tooltip would double this one while it is open
          title: open ? undefined : title,
          "aria-describedby": open ? id : undefined,
        }),
      })}
      {open && (
        <Popup
          anchor={anchor}
          gap={8}
          id={id}
          role="tooltip"
          className="crystal-tooltip"
          onPointerEnter={() => change(true)}
          onPointerLeave={hover.onPointerLeave}
        >
          {title}
        </Popup>
      )}
    </>
  );
};

export default Tooltip;
