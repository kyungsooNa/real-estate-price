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

/**
 * 시군구 코드가 시·도(11) 또는 시군구(11680)에 드는지. 숫자 다섯 자리의 범위로 비교한다.
 * 앞글자 비교(starts_with)는 DB가 몇 곳이나 해당하는지 어림하지 못해 느린 방법을 고른다.
 */
export const inRegionSql = (column: string, param: string) =>
  `${column} BETWEEN rpad(${param}, 5, '0')::char(5) AND rpad(${param}, 5, '9')::char(5)`;
