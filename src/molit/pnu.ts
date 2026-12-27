import type { RawItem } from "./parse";

/**
 * 필지고유번호(19자리) = 시군구 5 + 읍면동 5 + 대지구분 1(1 일반, 2 산) + 본번 4 + 부번 4.
 * 하나라도 없거나 형식이 다르면 추측하지 않고 null을 돌려준다.
 */
export function toPnu(raw: RawItem): string | null {
  const { sggCd = "", umdCd = "", landCd = "", bonbun = "", bubun = "" } = raw;
  const valid =
    /^\d{5}$/.test(sggCd) && /^\d{5}$/.test(umdCd) && /^[12]$/.test(landCd) &&
    /^\d{1,4}$/.test(bonbun) && Number(bonbun) > 0 && /^\d{1,4}$/.test(bubun);
  return valid ? `${sggCd}${umdCd}${landCd}${bonbun.padStart(4, "0")}${bubun.padStart(4, "0")}` : null;
}

/** PNU의 지번을 응답의 jibun과 같은 표기로 바꾼다: '12-3', '산 5' → '산5' */
export function pnuToJibun(pnu: string): string {
  const [main, sub] = [Number(pnu.slice(11, 15)), Number(pnu.slice(15))];
  return `${pnu[10] === "2" ? "산" : ""}${main}${sub ? `-${sub}` : ""}`;
}
