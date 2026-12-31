import React from "react";

// A checkbox drawn as a switch. Extra props go to the input.
const Switch = ({ label, ...inputProps }) => (
  <label className="crystal-switch-label">
    <input
      {...inputProps}
      type="checkbox"
      role="switch"
      className="crystal-switch"
    />
    <span>{label}</span>
  </label>
);

export default Switch;
