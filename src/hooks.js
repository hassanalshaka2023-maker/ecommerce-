import { useCallback, useEffect, useRef, useState } from "react";

// Abort stale requests when a filter, page or account changes.
export function useResource(loader, dependencies = []) {
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  const [revision, setRevision] = useState(0);
  const previousKey = useRef("");
  const key = JSON.stringify(dependencies);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const sameResource = previousKey.current === key;
    previousKey.current = key;
    setState((previous) => ({
      data: sameResource ? previous.data : null,
      loading: true,
      error: "",
    }));
    Promise.resolve()
      .then(() => loader(controller.signal))
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ data, loading: false, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...previous,
            loading: false,
            error: error.message,
          }));
      });
    return () => controller.abort();
  }, [...dependencies, revision]);
  return { ...state, reload };
}

export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
