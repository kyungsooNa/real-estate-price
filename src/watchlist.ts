import { toAreaGroup } from "./area";
import type { WatchEvent, WatchUpdate } from "./queries";

export const MAX_WATCH = 20;

export interface WatchItem {
  aptSeq: string;
  /** 면적 묶음 */
  area: number;
  /** 여기까지의 변경은 확인했다 (trade_events.id) */
  seen: number;
}

/**
 * 브라우저에 저장된 값은 손상됐거나 예전 형식일 수 있으므로 올바른 항목만 살린다.
 * 묶기 전 면적(84.9231)으로 저장된 항목은 묶음으로 바꾸고, 같은 묶음이 되면 놓치는 소식이 없도록 덜 확인한 쪽을 남긴다.
 */
export function parseWatchlist(json: string | null): WatchItem[] {
  try {
    const value: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(value)) return [];
    const items = new Map<string, WatchItem>();
    const valid = value.filter((v): v is WatchItem =>
      typeof v?.aptSeq === "string" && Number.isFinite(v.area) && v.area > 0 && Number.isSafeInteger(v.seen));
    for (const { aptSeq, area: areaM2, seen } of valid) {
      const area = toAreaGroup(areaM2);
      const key = `${aptSeq}:${area}`;
      items.set(key, { aptSeq, area, seen: Math.min(seen, items.get(key)?.seen ?? seen) });
    }
    return [...items.values()].slice(0, MAX_WATCH);
  } catch {
    return [];
  }
}

export const isSame = (a: { aptSeq: string; area: number }, b: { aptSeq: string; area: number }) =>
  a.aptSeq === b.aptSeq && a.area === b.area;

/** 마지막으로 확인한 뒤에 생긴 소식 */
export function unseenEvents(item: WatchItem, updates: WatchUpdate[]): WatchEvent[] {
  return updates.find((u) => isSame(item, u))?.events.filter((e) => e.id > item.seen) ?? [];
}

export function watchParams(items: WatchItem[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const item of items) {
    const key = `${item.aptSeq}:${toAreaGroup(item.area)}`;
    params.append("item", key);
    params.set(`seen.${key}`, String(Math.max(0, item.seen)));
  }
  return params;
}
