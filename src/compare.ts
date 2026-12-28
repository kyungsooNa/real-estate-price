import { toAreaGroup } from "./area";
import type { AreaSummary, Deal } from "./queries";
import { formatAmount } from "./format";

export const MAX_COMPARE = 3;

/** 같은 기간의 수집 월 수와 거래 통계를 비교표 한 열에 표시한다. */
export function comparePeriodStats(
  recent: { months: number; tradeCount: number; medianManwon: number | null }, missingMonthCount: number,
) {
  const collected = recent.months - missingMonthCount;
  const coverage = `${recent.months}개월 중 ${collected}개월 수집`;
  if (collected === 0) return { coverage, trades: "자료 없음", median: "자료 없음" };
  const prefix = missingMonthCount ? "수집분 " : "";
  return {
    coverage,
    trades: `${prefix}${recent.tradeCount}건`,
    median: recent.medianManwon === null ? "–" : prefix + formatAmount(recent.medianManwon),
  };
}
/** 최근 거래일이 이보다 벌어지면 가격 차이에 시세 변동이 섞였을 수 있다고 알린다. */
const DATE_GAP_DAYS = 90;
/** 전용면적이 이보다 다르면 같은 평형으로 보기 어렵다고 알리고, 비슷한 단지로 추천하지도 않는다. */
export const AREA_GAP_M2 = 5;

export interface CompareItem {
  aptSeq: string;
  /** 면적 묶음. null이면 거래가 가장 많은 묶음 */
  area: number | null;
}

/** 주소의 item=단지일련번호:면적 목록을 읽는다. 84.97처럼 묶기 전 면적이 든 주소도 받는다. 잘못된 값과 중복은 버린다. */
export function parseItems(value: string | string[] | undefined, max = MAX_COMPARE): CompareItem[] {
  const items = new Map<string, CompareItem>();
  for (const text of value === undefined ? [] : [value].flat()) {
    const match = text.match(/^([\w-]{1,40})(?::(\d{1,6}(?:\.\d{1,4})?))?$/);
    if (!match) continue;
    const item = { aptSeq: match[1]!, area: match[2] ? toAreaGroup(Number(match[2])) : null };
    items.set(`${item.aptSeq}:${item.area}`, item);
  }
  return [...items.values()].slice(0, max);
}

export function compareHref(items: CompareItem[], extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(extra);
  for (const { aptSeq, area } of items) params.append("item", area === null ? aptSeq : `${aptSeq}:${area}`);
  return `/compare?${params}`;
}

/** 원하는 면적이 있으면 그 면적, 없으면 유효 거래가 있는 가장 비슷한 면적, 기준이 없으면 거래가 가장 많은 면적. */
export function pickArea(areas: AreaSummary[], target: number | null): AreaSummary | undefined {
  const exact = areas.find((a) => a.area === target);
  if (exact) return exact;
  const traded = areas.filter((a) => a.tradeCount > 0);
  const candidates = traded.length > 0 ? traded : areas;
  const distance = (a: AreaSummary) => (target === null ? 0 : Math.abs(a.area - target));
  return candidates.toSorted((a, b) => distance(a) - distance(b) || b.tradeCount - a.tradeCount)[0];
}

/** 가격만 보고 판단하면 안 되는 이유를 알려준다. */
export function compareCautions(entries: { area: number; latestDeal: Deal | null }[]): string[] {
  const cautions: string[] = [];
  const times = entries.flatMap((e) => (e.latestDeal ? [Date.parse(e.latestDeal.dealDate)] : []));
  const gapDays = (Math.max(...times) - Math.min(...times)) / 86_400_000;
  if (times.length > 1 && gapDays >= DATE_GAP_DAYS) {
    cautions.push(
      `최근 거래일이 약 ${Math.round(gapDays / 30.4)}개월 차이 납니다. 가격 차이에 그동안의 시세 변동이 섞여 있을 수 있습니다.`,
    );
  }
  const areas = entries.map((e) => e.area);
  if (entries.length > 1 && Math.max(...areas) - Math.min(...areas) > AREA_GAP_M2) {
    cautions.push("전용면적이 서로 달라 금액을 그대로 비교하기 어렵습니다.");
  }
  return cautions;
}
