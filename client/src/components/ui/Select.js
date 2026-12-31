import React, { useCallback, useId, useRef, useState } from "react";
import { ArrowDropDown } from "../icons.js";
import Listbox, { nextOption, optionId } from "./Listbox.js";

const CLOSED = -1;

// Picks one of a few `options` ({ value, label, icon }), showing their icons,
// which a native select cannot. A test id on the field gives each option its
// own: `${testId}-${value}`.
const Select = ({
  label,
  value,
  options,
  onChange,
  "data-testid": testId,
}) => {
  const id = useId();
  const boxRef = useRef(null);
  const [active, setActive] = useState(CLOSED);
  const open = active !== CLOSED;
  const selected = options.findIndex((option) => option.value === value);

  const show = () => setActive(Math.max(selected, 0));
  const close = useCallback(() => setActive(CLOSED), []);
  const pick = (option) => {
    close();
    if (option.value !== value) onChange(option.value);
  };

  const handleKeyDown = (e) => {
    const next = nextOption(e.key, active, options.length);
    if (!open) {
      if (next === undefined && e.key !== "Enter" && e.key !== " ") return;
      show();
    } else if (next !== undefined) setActive(next);
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(options.length - 1);
    else if (e.key === "Enter" || e.key === " ") pick(options[active]);
    // Handled here, so that it does not also close the dialog around it
    else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
  };

  const renderOption = (option) => (
    <>
      {option.icon}
      {option.label}
    </>
  );

  return (
    <div className="crystal-field" data-testid={testId}>
      <span
        id={`${id}-label`}
        className="crystal-label"
        onClick={() => boxRef.current.focus()}
      >
        {label}
      </span>
      <div
        ref={boxRef}
        role="combobox"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={
          open ? optionId(`${id}-list`, active) : undefined
        }
        className="crystal-input crystal-select"
        onClick={open ? close : show}
        onKeyDown={handleKeyDown}
        onBlur={close}
      >
        {selected >= 0 && renderOption(options[selected])}
        <ArrowDropDown className="crystal-select-arrow" />
      </div>
      <input type="hidden" value={value} />
      {open && (
        <Listbox
          id={`${id}-list`}
          aria-labelledby={`${id}-label`}
          anchor={boxRef}
          options={options}
          active={active}
          onActive={setActive}
          onPick={pick}
          onClose={close}
          isSelected={(option) => option.value === value}
          getOptionProps={(option) => ({
            "data-testid": testId && `${testId}-${option.value}`,
          })}
          renderOption={renderOption}
        />
      )}
    </div>
  );
};

export default Select;
