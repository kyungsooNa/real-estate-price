"use client";

import Link from "next/link";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { WatchUpdate } from "../../src/queries";
import { isSame, watchParams, type WatchItem } from "../../src/watchlist";
import { useWatchlist } from "./use-watchlist";

interface Loaded {
  /** 이 결과를 요청할 때의 관심 목록 */
  key: string;
  cursor: number;
  updates: WatchUpdate[];
}

interface WatchState {
  /** 서버 렌더링 중에는 null */
  items: WatchItem[] | null;
  key: string;
  data: Loaded | null;
  failed: boolean;
  /** 마지막 요청이 maxAgeMs보다 오래됐으면 다시 받는다. */
  refresh: (maxAgeMs: number) => void;
  loadMore: (item: WatchItem, update: WatchUpdate, snapshot: Loaded) => Promise<void>;
}

const REOPENED_MS = 10 * 60_000;
const Context = createContext<WatchState>({
  items: null, key: "", data: null, failed: false, refresh: () => {}, loadMore: async () => {},
});
export const useWatch = () => use(Context);

async function fetchUpdates(params: string, signal?: AbortSignal): Promise<Omit<Loaded, "key">> {
  const response = await fetch(`/api/watch?${params}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** 메뉴, 홈, 관심 단지 화면이 같은 소식을 쓰도록 한 번만 받아 나눠 준다. 관심 단지가 없으면 요청하지 않는다. */
export function WatchProvider({ children }: { children: ReactNode }) {
  const items = useWatchlist();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const requestedAt = useRef<number | null>(null);
  const key = watchParams(items ?? []).toString();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    requestedAt.current = Date.now();
    setFailed(false);
    fetchUpdates(key, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData({ key, ...result }); })
      .catch(() => !controller.signal.aborted && setFailed(true));
    return () => controller.abort();
  }, [key, attempt]);

  const refresh = useCallback((maxAgeMs: number) => {
    if (requestedAt.current !== null && Date.now() - requestedAt.current >= maxAgeMs) setAttempt((n) => n + 1);
  }, []);

  // 며칠씩 열어 둔 탭으로 돌아왔을 때 예전 소식 수가 남아 있지 않게 한다.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh(REOPENED_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  async function loadMore(item: WatchItem, update: WatchUpdate, snapshot: Loaded) {
    const before = update.events.at(-1)!.id;
    const params = watchParams([item]);
    params.set("cursor", String(snapshot.cursor));
    params.set("before", String(before));
    const { updates } = await fetchUpdates(params.toString());
    const older = updates.find((row) => isSame(row, item))?.events;
    if (!older?.length) throw new Error("이전 소식이 없습니다.");
    setData((current) => {
      if (!current || current.key !== snapshot.key || current.cursor !== snapshot.cursor) return current;
      return { ...current, updates: current.updates.map((row) =>
        isSame(row, item) && row.events.at(-1)?.id === before ? { ...row, events: [...row.events, ...older] } : row,
      ) };
    });
  }

  return <Context value={{ items, key, data, failed, refresh, loadMore }}>{children}</Context>;
}

/** 받지 못했으면 0이다. 메뉴와 홈은 이때 아무것도 표시하지 않고, 실패는 관심 단지 화면에서 알린다. */
function useUnseenCount(): number {
  const { key, data } = useWatch();
  return data?.key === key ? data.updates.reduce((sum, row) => sum + row.unreadCount, 0) : 0;
}

export function WatchBadge() {
  const count = useUnseenCount();
  if (count === 0) return null;
  return (
    <span className="count">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only"> 확인하지 않은 소식 {count}건</span>
    </span>
  );
}

export function WatchNotice() {
  const count = useUnseenCount();
  if (count === 0) return null;
  return <p className="notice"><Link href="/watch">관심 단지에 확인하지 않은 소식이 {count}건 있습니다.</Link></p>;
}
