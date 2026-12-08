import { useEffect, useState } from "react";

export const DEFAULT_DEBOUNCE_MS = 300;

export default function useDebouncedValue(value, delay = DEFAULT_DEBOUNCE_MS) {
  const [debouncedValue, setDebouncedValue] = useState(value);

  if ((value === "" || delay <= 0) && debouncedValue !== value) {
    setDebouncedValue(value);
  }

  useEffect(() => {
    if (value === "" || delay <= 0) return undefined;
    const timer = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return value === "" || delay <= 0 ? value : debouncedValue;
}
