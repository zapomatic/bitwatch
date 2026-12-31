import React, {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// Matches the crystal-dialog-closing animation in theme.css
const FADE = 150;

const TitleId = createContext(undefined);

// A modal dialog on the browser's own <dialog>, which keeps focus inside and
// gives it back afterwards. `size` caps the width, and `fullWidth` makes it take
// that width whatever it holds.
export const Dialog = ({
  open,
  onClose,
  size = "sm",
  fullWidth = false,
  children,
  ...props
}) => {
  const ref = useRef(null);
  const titleId = useId();
  const pressedOutside = useRef(false);
  // Outlives `open`, so the content stays while the dialog fades out
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      // Still fading out: close it, so that showing it moves the focus again
      if (dialog.open) dialog.close();
      dialog.showModal();
      // The browser would focus the content instead, when that scrolls
      dialog.querySelector("input:enabled, button:enabled")?.focus();
      return;
    }
    const timer = setTimeout(() => {
      dialog.close();
      setMounted(false);
    }, FADE);
    return () => clearTimeout(timer);
  }, [open]);

  if (!mounted) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`crystal-dialog crystal-dialog-${size} ${
        fullWidth ? "crystal-dialog-full" : ""
      } ${open ? "" : "crystal-dialog-closing"}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A browser may close it without asking when Escape is pressed again
      onClose={() => open && !ref.current.open && onClose()}
      // A click on the backdrop reports the dialog itself. It has to start
      // there too, or selecting text and letting go outside would close it. The
      // press that closes an open list is not meant for the dialog.
      onPointerDown={(e) => {
        pressedOutside.current =
          e.target === e.currentTarget &&
          !e.currentTarget.querySelector('[role="listbox"]');
      }}
      onClick={(e) =>
        e.target === e.currentTarget && pressedOutside.current && onClose()
      }
      {...props}
    >
      {/* Inert while it fades, so that a second Enter or click cannot send its
          form again. React 18 only passes the attribute on as a string. */}
      <div className="crystal-dialog-paper" inert={open ? undefined : ""}>
        <TitleId.Provider value={titleId}>{children}</TitleId.Provider>
      </div>
    </dialog>
  );
};

export const DialogTitle = ({ children }) => (
  <h2 id={useContext(TitleId)} className="crystal-dialog-title">
    {children}
  </h2>
);

export const DialogContent = ({ children }) => (
  <div className="crystal-dialog-content">{children}</div>
);

export const DialogActions = ({ children }) => (
  <div className="crystal-dialog-actions">{children}</div>
);
