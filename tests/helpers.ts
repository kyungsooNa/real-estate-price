import type { RawItem } from "../src/molit/parse";

/** 실제 응답을 캡처한 것이 아니라 알려진 필드명으로 만든 가상 거래다. */
export function item(overrides: RawItem = {}): RawItem {
  return {
    sggCd: "11680", umdNm: "가상동", aptNm: "샘플아파트", jibun: "12-3", aptSeq: "11680-1",
    roadNm: "샘플로", roadNmBonbun: "00010", roadNmBubun: "00002", buildYear: "2005",
    dealYear: "2024", dealMonth: "1", dealDay: "5", dealAmount: "115,000", excluUseAr: "84.97", floor: "7",
    aptDong: " ", dealingGbn: "중개거래", cdealType: " ", cdealDay: " ", rgstDate: " ",
    ...overrides,
  };
}

export function pageXml(items: RawItem[], pageNo = 1, totalCount = items.length): string {
  const body = items
    .map((i) => `<item>${Object.entries(i).map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</item>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>` +
    `<body><items>${body}</items><numOfRows>2</numOfRows><pageNo>${pageNo}</pageNo><totalCount>${totalCount}</totalCount></body></response>`;
}

export const gatewayErrorXml = (code: string, message: string) =>
  `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>${message}</returnAuthMsg>` +
  `<returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;

/** 월별 거래 목록을 페이지로 나눠 응답하는 가짜 API. intercept로 특정 요청만 바꿀 수 있다. */
export function fakeApi(
  data: Record<string, RawItem[]>,
  intercept: (month: string, page: number) => Response | undefined = () => undefined,
): typeof fetch {
  return async (input) => {
    const params = new URL(String(input)).searchParams;
    const month = params.get("DEAL_YMD")!;
    const page = Number(params.get("pageNo"));
    const size = Number(params.get("numOfRows"));
    const all = data[month] ?? [];
    return intercept(month, page) ?? new Response(pageXml(all.slice((page - 1) * size, page * size), page, all.length));
  };
}
