import { useState } from "react";

// A number that goes up each time `open` turns true. Used as the key of a
// dialog's form, it gives every opening fresh state from its first render, even
// when the dialog is opened again before it has finished closing.
const useOpeningKey = (open) => {
  const [previous, setPrevious] = useState({ open, key: 0 });
  if (previous.open === open) return previous.key;
  const key = previous.key + (open ? 1 : 0);
  setPrevious({ open, key });
  return key;
};

export default useOpeningKey;
