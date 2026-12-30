import { useEffect, useRef, useState } from "react";

// Saving and error state of one dialog opening. Sends once at a time, and stays
// open with the server's message on error. A reply that arrives after its form
// was replaced or removed is ignored, so it cannot close a newer opening.
const useDialogSubmit = (onClose) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Set at once, unlike `saving`, which waits for the next render
  const pending = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = async (send) => {
    if (pending.current) return;
    pending.current = true;
    setError("");
    setSaving(true);
    const response = await send();
    if (!mounted.current) return;
    pending.current = false;
    setSaving(false);
    if (response?.error) {
      setError(response.error.toString());
      return;
    }
    onClose();
  };

  return { saving, error, setError, submit };
};

export default useDialogSubmit;
