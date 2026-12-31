import React, { useEffect, useRef } from "react";
import Popup from "./Popup.js";

export const optionId = (listId, index) => `${listId}-${index}`;

// The option an arrow key moves to, wrapping at both ends. `active` is -1 when
// no option is highlighted. Undefined for any other key.
export const nextOption = (key, active, count) => {
  if (key === "ArrowDown") return (active + 1) % count;
  if (key === "ArrowUp") return (active <= 0 ? count : active) - 1;
};

// The open list of a Select or Combobox. Focus stays on the control, which
// points at the highlighted option with aria-activedescendant.
const Listbox = ({
  id,
  anchor,
  options,
  active,
  onActive,
  onPick,
  onClose,
  isSelected,
  getOptionProps,
  renderOption,
  ...props
}) => {
  const activeRef = useRef(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  // Losing focus closes the list too, but a tap outside does not always take
  // the focus away on touch screens
  useEffect(() => {
    const onPointerDown = ({ target }) => {
      if (anchor.current?.contains(target)) return;
      if (target.closest?.('[role="listbox"]')?.id === id) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [anchor, id, onClose]);

  return (
    <Popup
      anchor={anchor}
      matchWidth
      id={id}
      role="listbox"
      className="crystal-listbox"
      // Keeps the focus on the control while its list is clicked or scrolled
      onMouseDown={(e) => e.preventDefault()}
      {...props}
    >
      {options.map((option, index) => (
        <div
          key={option.value}
          id={optionId(id, index)}
          ref={index === active ? activeRef : null}
          role="option"
          aria-selected={isSelected(option, index)}
          className={`crystal-option ${index === active ? "crystal-option-active" : ""}`.trim()}
          // Not on enter: a list scrolled by the keyboard under a resting
          // pointer would move the highlight
          onMouseMove={() => index !== active && onActive(index)}
          onClick={() => onPick(option)}
          {...getOptionProps?.(option)}
        >
          {renderOption(option)}
        </div>
      ))}
    </Popup>
  );
};

export default Listbox;
