export const MAX_WATCH = 20;

export interface WatchItem {
  aptSeq: string;
  area: number;
  /** 여기까지의 변경은 확인했다 (trade_events.id) */
  seen: number;
}

/** 브라우저에 저장된 값은 손상됐거나 예전 형식일 수 있으므로 올바른 항목만 살린다. */
export function parseWatchlist(json: string | null): WatchItem[] {
  try {
    const value: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((v): v is WatchItem =>
        typeof v?.aptSeq === "string" && Number.isFinite(v.area) && v.area > 0 && Number.isSafeInteger(v.seen))
      .map(({ aptSeq, area, seen }) => ({ aptSeq, area, seen }))
      .slice(0, MAX_WATCH);
  } catch {
    return [];
  }
}

export const isSame = (a: { aptSeq: string; area: number }, b: { aptSeq: string; area: number }) =>
  a.aptSeq === b.aptSeq && a.area === b.area;

export function watchParams(items: WatchItem[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const item of items) {
    const key = `${item.aptSeq}:${item.area}`;
    params.append("item", key);
    params.set(`seen.${key}`, String(Math.max(0, item.seen)));
  }
  return params;
}
