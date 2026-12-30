import { regionName } from "./regions";
import type { TradeFilter } from "./queries";

export const PERIODS = [3, 6, 12, 36];

/** 겹치지 않는 전용면적 구간(이상~미만). 흔한 59·74·84㎡가 구간 가운데에 오도록 나눴다. */
export const AREA_BANDS = [
  { key: "50", label: "50㎡ 미만", min: 0, max: 50 },
  { key: "59", label: "59㎡ 안팎 (50~70)", min: 50, max: 70 },
  { key: "74", label: "74㎡ 안팎 (70~80)", min: 70, max: 80 },
  { key: "84", label: "84㎡ 안팎 (80~90)", min: 80, max: 90 },
  { key: "101", label: "90~120㎡", min: 90, max: 120 },
  { key: "120", label: "120㎡ 이상", min: 120, max: null },
];

export const SORTS = [
  { key: "recent", label: "최근 거래순" },
  { key: "price", label: "낮은 금액순" },
] as const;

export interface FindForm {
  region: string;
  area: string;
  min: string;
  max: string;
  months: string;
  sort: string;
}

type Params = Record<string, string | string[] | undefined>;

/** 주소의 조건을 읽는다. form은 입력칸에 되돌려 줄 값, filter는 조건이 올바를 때만 있다. */
export function parseFind(params: Params): { form: FindForm; submitted: boolean; filter?: TradeFilter; error?: string } {
  const get = (name: string) => [params[name]].flat()[0]?.trim() ?? "";
  const submitted = ["region", "area", "min", "max", "months"].some((name) => params[name] !== undefined);
  const form: FindForm = {
    region: get("region"),
    area: submitted ? get("area") : "84",
    min: get("min"),
    max: get("max"),
    months: get("months") || "12",
    sort: get("sort") || "recent",
  };
  if (!submitted) return { form, submitted };

  const fail = (error: string) => ({ form, submitted, error });
  const region = form.region.match(/^(?:(\d{2})|(\d{5})(?::([^\0]{1,30}))?)$/);
  if (form.region && !region) return fail("지역을 다시 골라 주세요.");
  const band = AREA_BANDS.find((b) => b.key === form.area);
  if (form.area && !band) return fail("전용면적을 다시 골라 주세요.");
  if (!PERIODS.includes(Number(form.months))) return fail("기간을 다시 골라 주세요.");
  if (!SORTS.some((s) => s.key === form.sort)) return fail("정렬을 다시 골라 주세요.");
  const [min, max] = [toManwon(form.min), toManwon(form.max)];
  if (min === undefined || max === undefined) return fail("금액은 억 단위 숫자로 입력해 주세요. 예: 15 또는 12.5");
  if (min !== null && max !== null && min > max) return fail("최저 금액이 최고 금액보다 큽니다.");

  return {
    form,
    submitted,
    filter: {
      sggCd: region?.[1] ?? region?.[2] ?? null,
      umdName: region?.[3] ?? null,
      minArea: band?.min ?? null,
      maxArea: band?.max ?? null,
      minAmount: min,
      maxAmount: max,
      months: Number(form.months),
      sort: form.sort as TradeFilter["sort"],
    },
  };
}

/** 억 단위 입력 → 만원. 빈 값은 null, 잘못된 값은 undefined. */
function toManwon(value: string): number | null | undefined {
  if (value === "") return null;
  return /^\d{1,3}(\.\d{1,4})?$/.test(value) ? Math.round(Number(value) * 10_000) : undefined;
}

/** 조건을 한 줄로 적는다. */
export function findLabel(form: ReturnType<typeof parseFind>["form"]): string {
  const [min, max] = [form.min && `${form.min}억`, form.max && `${form.max}억`];
  return [
    form.region ? [regionName(form.region.slice(0, 5)), form.region.slice(6)].filter(Boolean).join(" ") : "전체 지역",
    AREA_BANDS.find((b) => b.key === form.area)?.label ?? "모든 면적",
    min && max ? `${min}~${max}` : max ? `${max} 이하` : min ? `${min} 이상` : "금액 제한 없음",
    `최근 ${form.months}개월`,
    form.sort === "price" && "낮은 금액순",
  ].filter(Boolean).join(" · ");
}

export interface LastFind {
  query: string;
  label: string;
}

/** 브라우저에 저장된 지난 조건. 지금도 올바른 조건일 때만 준다. */
export function parseLastFind(json: string | null): LastFind | null {
  try {
    const value = JSON.parse(json ?? "null");
    if (typeof value?.query !== "string" || typeof value.label !== "string") return null;
    if (!parseFind(Object.fromEntries(new URLSearchParams(value.query))).filter) return null;
    return { query: value.query, label: value.label };
  } catch {
    return null;
  }
}
