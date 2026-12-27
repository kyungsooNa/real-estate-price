"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseWatchlist, type WatchItem } from "../../src/watchlist";

const KEY = "watchlist";
const CHANGED = "watchlist-changed"; // storage 이벤트는 다른 탭에만 오므로 같은 탭에는 직접 알린다

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

/** 최신 저장값을 바탕으로 바꾼다. 브라우저가 저장을 막으면 false. */
export function updateWatchlist(change: (items: WatchItem[]) => WatchItem[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(change(parseWatchlist(read()))));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

/** 서버 렌더링 중에는 브라우저 저장소를 알 수 없으므로 null이다. */
export function useWatchlist(): WatchItem[] | null {
  const json = useSyncExternalStore<string | null>(subscribe, read, () => null);
  return useMemo(() => (json === null ? null : parseWatchlist(json)), [json]);
}
