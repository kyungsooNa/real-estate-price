/** 만원 단위 금액 → '11억 5,000만원' */
export function formatAmount(manwon: number): string {
  const eok = Math.trunc(manwon / 10_000);
  const rest = manwon % 10_000;
  if (eok === 0) return `${rest.toLocaleString("ko-KR")}만원`;
  return rest === 0 ? `${eok}억원` : `${eok}억 ${rest.toLocaleString("ko-KR")}만원`;
}

/** 'YYYY-MM-DD' → 'YYYY.MM.DD' */
export const formatDate = (date: string) => date.replaceAll("-", ".");

/** 'YYYYMM' → 'YYYY.MM' */
export const formatMonth = (ym: string) => `${ym.slice(0, 4)}.${ym.slice(4)}`;

export const formatFloor = (floor: number | null) => (floor === null ? "층 정보 없음" : `${floor}층`);
