import { useCallback, useEffect, useState } from "react";

const current = () => window.location.pathname.replace(/\/+$/, "") || "/";

export const usePath = () => {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const sync = () => setPath(current());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const navigate = useCallback((to) => {
    if (to !== current()) window.history.pushState(null, "", to);
    setPath(to);
  }, []);
  return [path, navigate];
};
