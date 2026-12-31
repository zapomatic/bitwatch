import React, { useCallback, useId, useRef, useState } from "react";
import { ArrowDropDown, Close } from "../icons.js";
import Listbox, { nextOption, optionId } from "./Listbox.js";

const NONE = -1;

// A text field that suggests `options` ({ value, label }) but takes any text.
// Extra props go to the input.
const Combobox = ({
  label,
  value,
  options,
  onChange,
  helperText,
  ...inputProps
}) => {
  const id = useId();
  const anchorRef = useRef(null);
  const inputRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(NONE);
  // Only typing narrows the list: opened again, it offers every option
  const [typed, setTyped] = useState(false);

  const query = value.trim().toLowerCase();
  const matches = typed
    ? options.filter((option) => option.value.toLowerCase().includes(query))
    : options;
  const showing = open && matches.length > 0;

  const show = (index = NONE) => {
    setTyped(false);
    setActive(index);
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), []);
  const pick = (option) => {
    close();
    onChange(option.value);
  };

  const handleKeyDown = (e) => {
    const { length } = showing ? matches : options;
    const next = nextOption(e.key, showing ? active : NONE, length);
    if (next !== undefined) {
      if (showing) setActive(next);
      else show(next);
    } else if (!showing) return;
    // While the list shows, Enter settles the text instead of saving the form,
    // and Escape closes the list instead of the dialog around it
    else if (e.key === "Enter") {
      if (active === NONE) close();
      else pick(matches[active]);
    } else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
  };

  return (
    <div className="crystal-field">
      <label htmlFor={id} className="crystal-label">
        {label}
      </label>
      <div ref={anchorRef} className="crystal-combobox">
        <input
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          {...inputProps}
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={showing}
          aria-controls={showing ? `${id}-list` : undefined}
          aria-activedescendant={
            showing && active !== NONE
              ? optionId(`${id}-list`, active)
              : undefined
          }
          aria-describedby={`${id}-help`}
          className="crystal-input"
          value={value}
          onChange={(e) => {
            setTyped(true);
            setActive(NONE);
            setOpen(true);
            onChange(e.target.value);
          }}
          onClick={() => !showing && show()}
          onKeyDown={handleKeyDown}
          onBlur={close}
        />
        {/* The keyboard has its own ways to do both, so neither is a tab stop.
            Keeping the focus on the input keeps the list open. */}
        <span
          className="crystal-combobox-buttons"
          onMouseDown={(e) => e.preventDefault()}
        >
          {value && (
            <button
              type="button"
              tabIndex={-1}
              className="crystal-round-button"
              aria-label={`Clear ${label}`}
              onClick={() => {
                onChange("");
                inputRef.current.focus();
              }}
            >
              <Close />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            className="crystal-round-button"
            aria-label={`${showing ? "Hide" : "Show"} ${label} options`}
            onClick={() => {
              if (showing) close();
              else show();
              inputRef.current.focus();
            }}
          >
            <ArrowDropDown className="crystal-select-arrow" />
          </button>
        </span>
      </div>
      <p id={`${id}-help`} className="crystal-caption">
        {helperText}
      </p>
      {showing && (
        <Listbox
          id={`${id}-list`}
          aria-label={label}
          anchor={anchorRef}
          options={matches}
          active={active}
          onActive={setActive}
          onPick={pick}
          onClose={close}
          isSelected={(option, index) => index === active}
          renderOption={(option) => (
            <div>
              {option.value}
              <div className="crystal-caption">{option.label}</div>
            </div>
          )}
        />
      )}
    </div>
  );
};

export default Combobox;
