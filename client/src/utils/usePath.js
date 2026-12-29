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
    // Compare the whole address so navigating also clears a query or hash
    const { pathname, search, hash } = window.location;
    if (to !== pathname + search + hash) window.history.pushState(null, "", to);
    setPath(to);
  }, []);
  return [path, navigate];
};
