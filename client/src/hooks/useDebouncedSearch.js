import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_DEBOUNCE_MS } from "./useDebouncedValue.js";

export default function useDebouncedSearch(onSearch, initialValue = "", delay = DEFAULT_DEBOUNCE_MS) {
  const [value, setValue] = useState(initialValue);
  const timer = useRef(null);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const replace = useCallback((nextValue) => {
    cancel();
    setValue(nextValue);
  }, [cancel]);

  function update(nextValue) {
    replace(nextValue);
    const search = nextValue.trim();
    if (!search || delay <= 0) {
      onSearch(search);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      onSearch(search);
    }, delay);
  }

  return { value, update, replace, cancel };
}
