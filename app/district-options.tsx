import { districtName, groupDistricts, regionName } from "../src/regions";

/** 시군구 선택지. 시·도가 둘 이상이면 시·도별로 묶는다. short면 시·도 이름을 뺀다. */
export function DistrictOptions({ codes, short = false }: { codes: string[]; short?: boolean }) {
  const groups = groupDistricts(codes);
  if (groups.length === 1) {
    return groups[0]!.districts.map((code) => <option key={code} value={code}>{short ? districtName(code) : regionName(code)}</option>);
  }
  return groups.map(({ province, label, districts }) => (
    <optgroup key={province} label={label}>
      {districts.map((code) => <option key={code} value={code}>{districtName(code)}</option>)}
    </optgroup>
  ));
}

/** 서울만 있으면 자치구, 다른 시·도가 섞이면 시·군·구 */
export const districtLabel = (codes: string[]) => (codes.every((code) => code.startsWith("11")) ? "자치구" : "시·군·구");
