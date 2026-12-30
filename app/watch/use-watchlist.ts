"use client";

import { useMemo } from "react";
import { parseWatchlist, type WatchItem } from "../../src/watchlist";
import { browserStore } from "../browser-store";

const store = browserStore("watchlist");

/** 최신 저장값을 바탕으로 바꾼다. 브라우저가 저장을 막으면 false. */
export const updateWatchlist = (change: (items: WatchItem[]) => WatchItem[]): boolean =>
  store.write(JSON.stringify(change(parseWatchlist(store.read()))));

/** 서버 렌더링 중에는 브라우저 저장소를 알 수 없으므로 null이다. */
export function useWatchlist(): WatchItem[] | null {
  const json = store.useValue();
  return useMemo(() => (json === undefined ? null : parseWatchlist(json)), [json]);
}
