export const MAX_RECENT = 6;

/** 최근 본 단지. 금액은 시간이 지나면 틀린 값이 되므로 저장하지 않는다. */
export interface RecentComplex {
  aptSeq: string;
  /** 마지막으로 본 면적 묶음 */
  area: number;
  name: string;
  place: string;
}

/** 브라우저에 저장된 값은 손상됐을 수 있으므로 올바른 항목만 살린다. */
export function parseRecent(json: string | null): RecentComplex[] {
  try {
    const value: unknown = JSON.parse(json ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((v): v is RecentComplex =>
        typeof v?.aptSeq === "string" && typeof v.name === "string" && typeof v.place === "string" && Number.isFinite(v.area) && v.area > 0)
      .map(({ aptSeq, area, name, place }) => ({ aptSeq, area, name, place }))
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/** 맨 앞에 넣는다. 같은 단지는 면적이 달라도 하나로 둔다. */
export const addRecent = (list: RecentComplex[], viewed: RecentComplex) =>
  [viewed, ...list.filter((r) => r.aptSeq !== viewed.aptSeq)].slice(0, MAX_RECENT);
