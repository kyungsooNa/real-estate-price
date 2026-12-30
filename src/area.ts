/**
 * 면적 묶음: 전용면적의 소수점 아래를 버린 값(㎡). 84.92와 84.99는 모두 84다.
 * 규칙을 바꿀 때는 아래 두 식을 함께 고친다. 개별 거래에는 원래 면적을 그대로 보여준다.
 */
export const toAreaGroup = (areaM2: number) => Math.trunc(areaM2);
export const AREA_GROUP_SQL = "trunc(area_m2)";

export const formatAreaGroup = (area: number) => `${area}㎡대`;

/** 전용면적 구간: min 이상, max 미만. null이면 제한이 없다. */
export interface AreaRange {
  min: number | null;
  max: number | null;
}
export const ALL_AREAS: AreaRange = { min: null, max: null };
