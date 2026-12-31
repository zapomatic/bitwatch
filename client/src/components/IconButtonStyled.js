import React from "react";

// A round button around an icon. Give it an aria-label or a title, and set
// `variant` to "success" or "danger" to colour it.
const IconButtonStyled = ({ icon, variant, ...props }) => (
  <button
    type="button"
    className={`crystal-icon-button ${
      variant ? `crystal-icon-button-${variant}` : ""
    }`.trim()}
    {...props}
  >
    {icon}
  </button>
);

export default IconButtonStyled;
