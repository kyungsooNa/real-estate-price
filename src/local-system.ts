/** 앱을 켜고 끄는 도우미(scripts/system-server.mjs). 이 PC에서 Run.bat으로 켰을 때만 있다. */
export const HELPER_URL = "http://127.0.0.1:3001/";

const READS = ["status", "daily-collection"];
const ACTIONS = ["update", "stop", "collect", "collect-gyeonggi"];

const token = async (helper: string) => {
  const page = await (await fetch(helper, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) })).text();
  return page.match(/name="system-token" content="([^"]+)"/)?.[1] ?? "";
};
let saved: string | undefined;

/**
 * 시스템 관리 화면의 요청을 도우미에게 전한다.
 * 이 PC의 앱을 끄고 켜는 일이므로, 다른 사이트가 브라우저를 거쳐 시키지 못하게 주소와 출처를 확인한다.
 */
export async function forwardToHelper(request: Request, action: string, helper = HELPER_URL): Promise<Response> {
  const host = request.headers.get("host") ?? "";
  const write = request.method === "POST";
  if (process.env.ESTATE_LOCAL_SYSTEM !== "1" || !(write ? ACTIONS : READS).includes(action)) return new Response(null, { status: 404 });
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return new Response(null, { status: 403 });
  if (write && request.headers.get("origin") !== `http://${host}`) return new Response(null, { status: 403 });

  const send = async () => fetch(new URL(`api/${action}`, helper), {
    method: request.method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
    headers: { "x-estate-system-token": (saved ??= await token(helper)), ...(write && { Origin: new URL(helper).origin }) },
  });
  try {
    let response = await send();
    if (response.status === 403) { // 도우미가 다시 켜져 인증 정보가 바뀌었다.
      saved = undefined;
      response = await send();
    }
    return new Response(response.status === 200 ? await response.text() : null, {
      status: response.status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch {
    saved = undefined;
    return new Response(null, { status: 502 });
  }
}

/** 앱을 빌드하지 못했을 때 그 출력을 남기는 파일. 시스템 관리 화면이 이유를 보여준다. */
export const BUILD_ERROR_FILE = ".next/estate-build-error.txt";
