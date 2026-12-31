import React, { useId } from "react";

// A labelled input with help text below it. Extra props go to the input.
const TextField = ({ label, helperText, ...inputProps }) => {
  const id = useId();
  return (
    <div className="crystal-field">
      <label htmlFor={id} className="crystal-label">
        {label}
      </label>
      <input
        {...inputProps}
        id={id}
        className="crystal-input"
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="crystal-caption">
        {helperText}
      </p>
    </div>
  );
};

export default TextField;
