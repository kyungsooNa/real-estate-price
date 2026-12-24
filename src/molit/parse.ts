import { createHash } from "node:crypto";
import { XMLParser, XMLValidator } from "fast-xml-parser";

export type RawItem = Record<string, string>;

export interface Page {
  pageNo: number;
  totalCount: number;
  items: RawItem[];
}

export interface Trade {
  aptSeq: string;
  aptName: string;
  umdName: string;
  jibun: string | null;
  roadAddress: string | null;
  buildYear: number | null;
  dealDate: string;
  areaM2: string;
  amountManwon: number;
  floor: number | null;
  aptDong: string | null;
  dealingType: string | null;
  isCancelled: boolean;
  cancelledOn: string | null;
  registeredOn: string | null;
  raw: RawItem;
}

/** API가 오류 코드를 돌려준 경우. 22(일일 한도 초과), 30(미등록 키) 등. */
export class MolitApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(`API 오류 ${code}: ${message}`);
  }
}

const parser = new XMLParser({
  parseTagValue: false, // 지번 '0012', 금액 '115,000' 등을 원문 그대로 받는다
  ignoreAttributes: true,
  isArray: (name) => name === "item",
});

export function parsePage(xml: string): Page {
  if (XMLValidator.validate(xml) !== true) throw new Error("응답이 올바른 XML이 아닙니다.");
  const doc = parser.parse(xml);

  const gatewayError = doc.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (gatewayError) {
    throw new MolitApiError(
      String(gatewayError.returnReasonCode),
      String(gatewayError.returnAuthMsg || gatewayError.errMsg),
    );
  }
  const header = doc.response?.header;
  if (!header) throw new Error("응답에 response/header가 없습니다.");
  if (header.resultCode !== "000") {
    throw new MolitApiError(String(header.resultCode), String(header.resultMsg));
  }

  const body = doc.response.body;
  return {
    pageNo: toInt(body?.pageNo, "pageNo"),
    totalCount: toInt(body?.totalCount, "totalCount"),
    items: body.items?.item ?? [],
  };
}

export function parseTrade(raw: RawItem, sggCd: string, dealYm: string): Trade {
  const year = toInt(raw.dealYear, "dealYear");
  const month = toInt(raw.dealMonth, "dealMonth");
  const day = toInt(raw.dealDay, "dealDay");
  if (raw.sggCd !== sggCd || `${year}${pad(month)}` !== dealYm) {
    throw new Error(`요청(${sggCd}/${dealYm})과 다른 거래가 섞여 있습니다: ${raw.sggCd}/${year}${pad(month)}`);
  }
  const dealDate = toIsoDate(year, month, day);
  if (!dealDate) throw new Error(`계약일이 올바르지 않습니다: ${year}-${month}-${day}`);

  const areaM2 = required(raw.excluUseAr, "excluUseAr");
  if (!/^\d+(\.\d+)?$/.test(areaM2)) throw new Error(`excluUseAr 값이 숫자가 아닙니다: ${areaM2}`);

  const aptName = required(raw.aptNm, "aptNm");
  const umdName = required(raw.umdNm, "umdNm");
  const jibun = text(raw.jibun);

  return {
    aptSeq: text(raw.aptSeq) ?? fallbackAptSeq(sggCd, umdName, jibun, aptName),
    aptName,
    umdName,
    jibun,
    roadAddress: roadAddress(raw),
    buildYear: optionalInt(raw.buildYear, "buildYear"),
    dealDate,
    areaM2,
    amountManwon: toInt(raw.dealAmount?.replaceAll(",", ""), "dealAmount"),
    floor: optionalInt(raw.floor, "floor"),
    aptDong: text(raw.aptDong),
    dealingType: text(raw.dealingGbn),
    // 해제일만 있는 경우도 해제로 본다. 해제 거래가 시세에 섞이는 쪽이 더 위험하다.
    isCancelled: text(raw.cdealType) !== null || text(raw.cdealDay) !== null,
    cancelledOn: looseDate(raw.cdealDay),
    registeredOn: looseDate(raw.rgstDate),
    raw,
  };
}

/** 일련번호가 비어 있어도 거래를 버리지 않도록 주소와 이름으로 만드는 ID. URL에 쓰이므로 해시로 만든다. */
function fallbackAptSeq(...parts: (string | null)[]): string {
  return `no-seq-${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16)}`;
}

function text(value: string | undefined): string | null {
  return value?.trim() || null;
}

function required(value: string | undefined, field: string): string {
  const result = text(value);
  if (!result) throw new Error(`필수 값 ${field}이(가) 비어 있습니다.`);
  return result;
}

function toInt(value: string | undefined, field: string): number {
  const trimmed = required(value, field);
  if (!/^-?\d+$/.test(trimmed)) throw new Error(`${field} 값이 정수가 아닙니다: ${trimmed}`);
  return Number(trimmed);
}

function optionalInt(value: string | undefined, field: string): number | null {
  return text(value) === null ? null : toInt(value, field);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function toIsoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** '24.05.17', '2024-05-17', '20240517'을 받는다. 모르는 형식은 null이며 원문은 raw에 남는다. */
function looseDate(value: string | undefined): string | null {
  const match = text(value)?.match(/^(\d{4}|\d{2})[.-]?(\d{2})[.-]?(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  return toIsoDate(year < 100 ? 2000 + year : year, Number(match[2]), Number(match[3]));
}

function roadAddress(raw: RawItem): string | null {
  const road = text(raw.roadNm);
  if (!road) return null;
  const main = Number(raw.roadNmBonbun);
  const sub = Number(raw.roadNmBubun);
  return main ? `${road} ${main}${sub ? `-${sub}` : ""}` : road;
}
