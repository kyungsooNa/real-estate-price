export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** HttpError는 안내 문구로, 그 밖의 오류는 내용을 숨긴 500으로 응답한다. */
export async function respond(handler: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await handler());
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

export function intParam(params: URLSearchParams, name: string, fallback: number, max: number): number {
  const value = params.get(name);
  if (value === null) return fallback;
  if (!/^\d{1,9}$/.test(value) || Number(value) < 1 || Number(value) > max) {
    throw new HttpError(400, `${name}은(는) 1~${max} 사이의 정수여야 합니다.`);
  }
  return Number(value);
}

/** 전용면적(㎡). DB의 numeric과 정확히 비교하도록 문자열로 넘긴다. */
export function areaParam(params: URLSearchParams): string | null {
  const value = params.get("area");
  if (value !== null && !/^\d{1,6}(\.\d{1,4})?$/.test(value)) {
    throw new HttpError(400, "area는 84.97처럼 소수점 넷째 자리까지의 숫자여야 합니다.");
  }
  return value;
}

export function isValidSearchQuery(query: string): boolean {
  return query.length >= 2 && query.length <= 50 && !query.includes("\0");
}
