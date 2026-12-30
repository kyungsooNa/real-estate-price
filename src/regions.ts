/** 시·도. 시군구 코드의 앞 두 자리 */
export const PROVINCES: Readonly<Record<string, string>> = { "11": "서울", "41": "경기" };

// 시군구 코드는 법정동코드(행정안전부)의 앞 다섯 자리이며, 실거래가 API가 받는 값이다. 구가 있는 시는 구 단위로만 있다.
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

/** 부천(2024.1)과 화성(2026.2)은 구가 새로 생겨 옛 시 코드(41190, 41590)를 넣지 않는다. */
export const GYEONGGI_DISTRICTS: Readonly<Record<string, string>> = {
  "41111": "수원시 장안구",
  "41113": "수원시 권선구",
  "41115": "수원시 팔달구",
  "41117": "수원시 영통구",
  "41131": "성남시 수정구",
  "41133": "성남시 중원구",
  "41135": "성남시 분당구",
  "41150": "의정부시",
  "41171": "안양시 만안구",
  "41173": "안양시 동안구",
  "41192": "부천시 원미구",
  "41194": "부천시 소사구",
  "41196": "부천시 오정구",
  "41210": "광명시",
  "41220": "평택시",
  "41250": "동두천시",
  "41271": "안산시 상록구",
  "41273": "안산시 단원구",
  "41281": "고양시 덕양구",
  "41285": "고양시 일산동구",
  "41287": "고양시 일산서구",
  "41290": "과천시",
  "41310": "구리시",
  "41360": "남양주시",
  "41370": "오산시",
  "41390": "시흥시",
  "41410": "군포시",
  "41430": "의왕시",
  "41450": "하남시",
  "41461": "용인시 처인구",
  "41463": "용인시 기흥구",
  "41465": "용인시 수지구",
  "41480": "파주시",
  "41500": "이천시",
  "41550": "안성시",
  "41570": "김포시",
  "41591": "화성시 만세구",
  "41593": "화성시 효행구",
  "41595": "화성시 병점구",
  "41597": "화성시 동탄구",
  "41610": "광주시",
  "41630": "양주시",
  "41650": "포천시",
  "41670": "여주시",
  "41800": "연천군",
  "41820": "가평군",
  "41830": "양평군",
};

const DISTRICTS: Readonly<Record<string, string>> = { ...SEOUL_DISTRICTS, ...GYEONGGI_DISTRICTS };

const provinceOf = (code: string) => PROVINCES[code.slice(0, 2)];

/** '11680' → '서울 강남구', '41135' → '경기 성남시 분당구', '41' → '경기 전체'. 모르는 코드는 그대로 둔다. */
export function regionName(code: string): string {
  if (code.length === 2) return PROVINCES[code] ? `${PROVINCES[code]} 전체` : code;
  return DISTRICTS[code] ? `${provinceOf(code)} ${DISTRICTS[code]}` : code;
}

/** 시·도를 뺀 이름 → '강남구', '성남시 분당구' */
export const districtName = (sggCd: string) => DISTRICTS[sggCd] ?? sggCd;

/** 검색에 쓰는 코드별 전체 이름 */
export const REGION_NAMES: Readonly<Record<string, string>> =
  Object.fromEntries(Object.keys(DISTRICTS).map((code) => [code, regionName(code)]));

/** 시·도별로 묶고 이름순으로 정렬한다. 시·도는 코드 순서(서울 먼저)다. */
export function groupDistricts(codes: string[]): { province: string; label: string; districts: string[] }[] {
  const unique = [...new Set(codes)];
  return [...new Set(unique.map((code) => code.slice(0, 2)))].sort().map((province) => ({
    province,
    label: PROVINCES[province] ?? province,
    districts: unique.filter((code) => code.startsWith(province))
      .sort((a, b) => districtName(a).localeCompare(districtName(b), "ko-KR")),
  }));
}

/** 같은 이름의 동이 여러 곳에 있어 시군구 이름을 붙인다 → '강남구 신사동', '성남시 분당구 정자동' */
export const placeName = ({ sggCd, umdName }: { sggCd: string; umdName: string }) =>
  [DISTRICTS[sggCd], umdName].filter(Boolean).join(" ");

/** 수집한 지역을 한마디로 줄인다 → '서울 강남구', '서울 25개 구 · 경기 3개 시·군·구' */
export function regionsLabel(codes: string[]): string {
  if (codes.length === 1) return regionName(codes[0]!);
  if (codes.some((code) => !DISTRICTS[code])) return `${codes.length}개 지역`;
  return groupDistricts(codes).map(({ province, label, districts }) =>
    districts.length === 1 ? regionName(districts[0]!) : `${label} ${districts.length}개 ${province === "11" ? "구" : "시·군·구"}`,
  ).join(" · ");
}

export interface Neighborhood {
  sggCd: string;
  umdName: string;
}

/** 지역의 최근 12개월 거래를 보는 조건 검색 주소. region은 '41', '11680', '11680:신사동' */
export const findHref = (region: string, area = "") => `/find?${new URLSearchParams({ region, area, months: "12" })}`;

/** 시세 동향 주소. 동까지 있는 지역은 그 시군구로 보낸다. */
export const trendHref = (region: string, area = "") =>
  `/trend?${new URLSearchParams({ region: region.slice(0, 5), ...(area && { area }) })}`;

/** 끝의 시·군·구·동·읍·면·리를 빼고 부르는 이름도 함께 준다. 한 글자가 되면(중구 → 중) 뺀다. */
const spoken = (name: string) => [name, name.replace(/[시군구동읍면리]$/, "")].filter((n) => n.length > 1);

/** '성남시 분당구' → 성남시분당구, 성남시분당, 성남분당구, 성남분당, 분당구, 분당 */
function districtAliases(sggCd: string): string[] {
  const parts = districtName(sggCd).split(" ").map(spoken);
  const last = parts.at(-1)!;
  return parts.length === 1 ? last : [...last, ...parts[0]!.flatMap((city) => last.map((district) => city + district))];
}

/** 검색어 전체가 지역 이름이면 그 지역을 준다. '강남', '분당 정자동', '성남시', '강남구 신사동' */
export function matchRegions(query: string, neighborhoods: Neighborhood[]): { region: string; label: string }[] {
  const text = query.replace(/\s+/g, "");
  const name = text.replace(/^(서울(특별시|시)?|경기도?)(?=.)/, "");
  const codes = groupDistricts(neighborhoods.map((n) => n.sggCd)).flatMap((g) => g.districts);

  const provinces = Object.keys(PROVINCES).filter((code) =>
    (code === "11" ? /^서울(특별시|시)?$/ : /^경기도?$/).test(text) && codes.some((c) => c.startsWith(code)));
  const districts = codes.filter((sggCd) => {
    const [city, district] = districtName(sggCd).split(" ");
    return districtAliases(sggCd).includes(name) || (district !== undefined && spoken(city!).includes(name));
  });
  const dongs = neighborhoods.filter(({ sggCd, umdName }) => {
    const [whole, last] = [umdName.replace(/\s+/g, ""), umdName.split(" ").at(-1)!]; // '봉담읍 와우리'는 '와우리'로도 찾는다
    return [...spoken(whole), ...spoken(last)].some((dong) =>
      name === dong || (name.endsWith(dong) && districtAliases(sggCd).includes(name.slice(0, -dong.length))));
  });
  return [
    ...provinces.map((region) => ({ region, label: regionName(region) })),
    ...districts.map((region) => ({ region, label: `${districtName(region)} 전체` })),
    ...dongs.map((n) => ({ region: `${n.sggCd}:${n.umdName}`, label: placeName(n) })),
  ];
}
