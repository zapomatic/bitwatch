import React from "react";

// Makes Enter in any field do the same as the submit button inside it, which
// also stops Enter while that button is disabled. The form adds no box of its
// own, so a dialog still scrolls its content between the title and the buttons.
const SubmitForm = ({ onSubmit, children }) => (
  <form
    noValidate
    onSubmit={(e) => {
      e.preventDefault();
      onSubmit();
    }}
    style={{ display: "contents" }}
  >
    {children}
  </form>
);

export default SubmitForm;
