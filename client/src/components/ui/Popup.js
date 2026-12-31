import React, { useCallback, useLayoutEffect, useRef } from "react";

// Space kept between a popup and the edge of the window
const MARGIN = 8;

// A box placed under `anchor` (a ref), or above it where there is more room.
// The popover attribute puts it in the browser's top layer, so a panel cannot
// clip it and an open dialog cannot cover it. Render it only while it is open.
const Popup = ({ anchor, gap = 4, matchWidth = false, ...props }) => {
  const ref = useRef(null);

  const place = useCallback(() => {
    const popup = ref.current;
    const around = anchor.current?.getBoundingClientRect();
    if (!popup || !around) return;
    const above = around.top - gap - MARGIN;
    const below = window.innerHeight - around.bottom - gap - MARGIN;
    popup.style.setProperty("--popup-room", `${Math.max(above, below)}px`);
    if (matchWidth) popup.style.width = `${around.width}px`;
    const { offsetWidth: width, offsetHeight: height } = popup;
    const top =
      height > below && above > below
        ? around.top - gap - height
        : around.bottom + gap;
    const centered = around.left + (around.width - width) / 2;
    const left = Math.max(
      MARGIN,
      Math.min(centered, window.innerWidth - width - MARGIN)
    );
    popup.style.top = `${top}px`;
    popup.style.left = `${left}px`;
  }, [anchor, gap, matchWidth]);

  useLayoutEffect(() => {
    // Older browsers still show it, but a panel can clip it
    ref.current.showPopover?.();
  }, []);

  useLayoutEffect(() => {
    window.addEventListener("resize", place);
    // Capture, because scroll events of the inner scrolling areas do not bubble
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [place]);

  // After every render, because its content may have changed size
  useLayoutEffect(place);

  return <div ref={ref} popover="manual" {...props} />;
};

export default Popup;
