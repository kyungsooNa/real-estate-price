import type { LatestDayDeal } from "./queries";

/** 만원 단위 금액 → '11억 5,000만원' */
export function formatAmount(manwon: number): string {
  const eok = Math.trunc(manwon / 10_000);
  const rest = manwon % 10_000;
  if (eok === 0) return `${rest.toLocaleString("ko-KR")}만원`;
  return rest === 0 ? `${eok}억원` : `${eok}억 ${rest.toLocaleString("ko-KR")}만원`;
}

/** 지도 표지처럼 좁은 곳에 쓰는 금액 → '11.5억', '9,500만' */
export const formatShortAmount = (manwon: number) =>
  manwon < 10_000 ? `${manwon.toLocaleString("ko-KR")}만` : `${Number((manwon / 10_000).toFixed(2))}억`;

export function formatLatestDayPrice(deal: Pick<LatestDayDeal, "dayCount" | "minAmountManwon" | "maxAmountManwon">): string {
  const { dayCount, minAmountManwon, maxAmountManwon } = deal;
  if (dayCount === 1) return formatAmount(minAmountManwon);
  const low = formatAmount(minAmountManwon).replace(/억원$/, "억");
  if (minAmountManwon === maxAmountManwon) return `${dayCount}건 · ${low}`;
  const high = formatAmount(maxAmountManwon).replace(/억원$/, "억");
  return `${dayCount}건 · ${low}~${high}`;
}

/** 'YYYY-MM-DD' → 'YYYY.MM.DD' */
export const formatDate = (date: string) => date.replaceAll("-", ".");

/** 'YYYYMM' → 'YYYY.MM' */
export const formatMonth = (ym: string) => `${ym.slice(0, 4)}.${ym.slice(4)}`;

export const formatFloor = (floor: number | null) => (floor === null ? "층 정보 없음" : `${floor}층`);

/** 자료의 동은 '101', 'A', '가동'처럼 섞여 있다. 숫자나 한 글자일 때만 '동'을 붙인다. */
export const formatDong = (dong: string) => (/^(\d+|[A-Za-z가-힣])$/.test(dong) ? `${dong}동` : dong);

/** 계약일이 한국 시간 오늘로부터 얼마나 지났는지: '오늘', '12일 전', '10개월 전', '1년 2개월 전' */
export function formatElapsed(date: string, now = new Date()): string {
  const today = new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [y1, m1, d1] = date.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = today.split("-").map(Number) as [number, number, number];
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (months < 1) {
    const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
    return days <= 0 ? "오늘" : `${days}일 전`;
  }
  const [years, rest] = [Math.floor(months / 12), months % 12];
  return `${[years && `${years}년`, rest && `${rest}개월`].filter(Boolean).join(" ")} 전`;
}
