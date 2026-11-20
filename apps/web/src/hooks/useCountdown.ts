import { useEffect, useRef, useState } from 'react';

/**
 * Countdown that restarts whenever `key` changes. Calls onDone once when it reaches zero.
 * Returns remaining seconds, or null when disabled.
 */
export function useCountdown(key: string | null, seconds: number, enabled: boolean, onDone: () => void): number | null {
  const [left, setLeft] = useState<number | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const remaining = useRef(seconds);

  useEffect(() => {
    remaining.current = seconds;
  }, [key, seconds]);

  useEffect(() => {
    if (!key || !enabled) {
      setLeft(null);
      return;
    }
    setLeft(remaining.current);
    const t = setInterval(() => {
      remaining.current -= 1;
      setLeft(remaining.current);
      if (remaining.current <= 0) {
        clearInterval(t);
        done.current();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [key, enabled]);

  return left;
}
