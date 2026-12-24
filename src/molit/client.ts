import { MolitApiError, parsePage, parseTrade, type Page, type Trade } from "./parse";

const ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";

export interface ClientOptions {
  serviceKey: string;
  fetch?: typeof fetch;
  pageSize?: number;
  /** 재시도 사이 대기(ms). 길이가 곧 재시도 횟수다. */
  retryDelays?: number[];
}

class RetryableError extends Error {}

/** 한 구·한 달의 모든 페이지를 받아 검증한다. 하나라도 어긋나면 예외를 던지고 일부 결과를 돌려주지 않는다. */
export async function fetchMonth(sggCd: string, dealYm: string, options: ClientOptions): Promise<Trade[]> {
  const items: Page["items"] = [];
  let totalCount: number | undefined;

  for (let pageNo = 1; totalCount === undefined || items.length < totalCount; pageNo++) {
    const page = await fetchPage(sggCd, dealYm, pageNo, options);
    if (page.pageNo !== pageNo) throw new Error(`${pageNo}페이지를 요청했지만 ${page.pageNo}페이지를 받았습니다.`);
    totalCount ??= page.totalCount;
    if (page.totalCount !== totalCount) {
      throw new Error(`수집 중 전체 건수가 바뀌었습니다: ${totalCount} → ${page.totalCount}`);
    }
    if (page.items.length === 0 && items.length < totalCount) {
      throw new Error(`응답이 부족합니다: 전체 ${totalCount}건 중 ${items.length}건만 받았습니다.`);
    }
    items.push(...page.items);
  }
  if (items.length !== totalCount) {
    throw new Error(`건수가 맞지 않습니다: 전체 ${totalCount}건, 수신 ${items.length}건`);
  }
  return items.map((item) => parseTrade(item, sggCd, dealYm));
}

async function fetchPage(sggCd: string, dealYm: string, pageNo: number, options: ClientOptions): Promise<Page> {
  const delays = options.retryDelays ?? [1_000, 3_000, 9_000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestPage(sggCd, dealYm, pageNo, options);
    } catch (error) {
      const delay = delays[attempt];
      if (!(error instanceof RetryableError) || delay === undefined) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

async function requestPage(sggCd: string, dealYm: string, pageNo: number, options: ClientOptions): Promise<Page> {
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    serviceKey: decodeKey(options.serviceKey),
    LAWD_CD: sggCd,
    DEAL_YMD: dealYm,
    pageNo: String(pageNo),
    numOfRows: String(options.pageSize ?? 1000),
  }).toString();

  let status: number;
  let body: string;
  try {
    const response = await (options.fetch ?? fetch)(url, { signal: AbortSignal.timeout(30_000) });
    status = response.status;
    body = await response.text();
  } catch (error) {
    // URL에 인증키가 있으므로 원본 오류를 그대로 노출하지 않는다.
    throw new RetryableError(`API에 연결하지 못했습니다 (${error instanceof Error ? error.name : "unknown"}).`);
  }

  if (status >= 500) throw new RetryableError(`API가 HTTP ${status}을(를) 반환했습니다.`);
  if (status !== 200) {
    throw new MolitApiError(`HTTP ${status}`, body.replaceAll(/<[^>]*>|\s+/g, " ").trim().slice(0, 200));
  }
  return parsePage(body);
}

/** 포털은 인코딩된 키와 디코딩된 키를 함께 준다. 이중 인코딩을 막기 위해 디코딩 형태로 통일한다. */
function decodeKey(key: string): string {
  return key.includes("%") ? decodeURIComponent(key) : key;
}
