import { useSyncExternalStore } from 'react';

/** Minimal path router (no dependency needed for three routes). */
function subscribe(cb: () => void) {
  window.addEventListener('popstate', cb);
  return () => window.removeEventListener('popstate', cb);
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname, () => '/');
}

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

/** Current «#name» (the only part of a claude.ai artifact link that reaches the page). */
export function useHash(): string {
  return useSyncExternalStore(subscribeHash, () => window.location.hash, () => '');
}

export function navigate(path: string) {
  if (window.location.pathname === path) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function query(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}
