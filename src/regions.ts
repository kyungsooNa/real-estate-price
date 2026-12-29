export const SEOUL_DISTRICTS: Readonly<Record<string, string>> = {
  "11110": "종로구",
  "11140": "중구",
  "11170": "용산구",
  "11200": "성동구",
  "11215": "광진구",
  "11230": "동대문구",
  "11260": "중랑구",
  "11290": "성북구",
  "11305": "강북구",
  "11320": "도봉구",
  "11350": "노원구",
  "11380": "은평구",
  "11410": "서대문구",
  "11440": "마포구",
  "11470": "양천구",
  "11500": "강서구",
  "11530": "구로구",
  "11545": "금천구",
  "11560": "영등포구",
  "11590": "동작구",
  "11620": "관악구",
  "11650": "서초구",
  "11680": "강남구",
  "11710": "송파구",
  "11740": "강동구",
};

export const regionName = (sggCd: string) => {
  const district = SEOUL_DISTRICTS[sggCd];
  return district ? `서울 ${district}` : sggCd;
};

/** 같은 이름의 동이 여러 구에 있어 구 이름을 붙인다 → '강남구 신사동' */
export const placeName = ({ sggCd, umdName }: { sggCd: string; umdName: string }) =>
  [SEOUL_DISTRICTS[sggCd], umdName].filter(Boolean).join(" ");

/** 수집한 지역을 한마디로 줄인다 → '서울 강남구', '서울 25개 구' */
export function regionsLabel(codes: string[]): string {
  if (codes.length === 1) return regionName(codes[0]!);
  return codes.every((code) => SEOUL_DISTRICTS[code]) ? `서울 ${codes.length}개 구` : `${codes.length}개 지역`;
}

export interface Neighborhood {
  sggCd: string;
  umdName: string;
}

/** 지역의 최근 12개월 거래를 보는 조건 검색 주소. region은 '11680' 또는 '11680:신사동' */
export const findHref = (region: string, area = "") => `/find?${new URLSearchParams({ region, area, months: "12" })}`;

/** 검색어 전체가 지역 이름이면 그 지역을 준다. '강남', '서울 강남구', '신사동', '강남구 신사동' */
export function matchRegions(query: string, neighborhoods: Neighborhood[]): { region: string; label: string }[] {
  const words = query.trim().split(/\s+/).filter((word, i) => i > 0 || !/^서울(시|특별시)?$/.test(word));
  const same = (name: string, suffix: string, word?: string) =>
    word === name || (word !== undefined && word.length > 1 && word + suffix === name);
  const inDistrict = (sggCd: string, word?: string) => same(SEOUL_DISTRICTS[sggCd] ?? "", "구", word);

  if (words.length === 0 || words.length > 2) return [];
  const dongs = neighborhoods
    .filter((n) => same(n.umdName, "동", words.at(-1)) && (words.length === 1 || inDistrict(n.sggCd, words[0])))
    .map((n) => ({ region: `${n.sggCd}:${n.umdName}`, label: placeName(n) }));
  const districts = words.length > 1 ? [] : [...new Set(neighborhoods.map((n) => n.sggCd))]
    .filter((sggCd) => inDistrict(sggCd, words[0]))
    .map((sggCd) => ({ region: sggCd, label: `${SEOUL_DISTRICTS[sggCd]} 전체` }));
  return [...districts, ...dongs];
}
