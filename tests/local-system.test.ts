import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createSystemServer } from "../scripts/system-server.mjs";
import { forwardToHelper } from "../src/local-system";

afterEach(() => vi.unstubAllEnvs());

async function startHelper(port = 0) {
  const server = await createSystemServer({
    historyFile: join(tmpdir(), `estate-forward-${process.pid}.json`), checkApp: async () => true,
    startWorker: () => spawn(process.execPath, ["-e", ""]),
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("주소를 확인할 수 없습니다.");
  return { port: address.port, url: `http://127.0.0.1:${address.port}/`, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) };
}
const call = (url: string, action: string, headers: Record<string, string> = {}, method = "GET") =>
  forwardToHelper(new Request(`http://127.0.0.1:3000/api/system/${action}`, { method, headers: { host: "127.0.0.1:3000", ...headers } }), action, url);

test("이 PC에서 켠 앱의 화면에서 온 요청만 도우미에게 전하고, 도우미가 다시 켜져도 이어진다", async () => {
  const helper = await startHelper();
  const origin = { origin: "http://127.0.0.1:3000" };
  expect((await call(helper.url, "status")).status).toBe(404); // 배포한 곳처럼 로컬 실행 표시가 없으면 없는 주소

  vi.stubEnv("ESTATE_LOCAL_SYSTEM", "1");
  expect(await (await call(helper.url, "status")).json()).toMatchObject({ running: true, task: null });
  expect((await call(helper.url, "status", { host: "evil.example:3000" })).status).toBe(403);
  expect((await call(helper.url, "stop", {}, "POST")).status).toBe(403);
  expect((await call(helper.url, "stop", { origin: "http://evil.example" }, "POST")).status).toBe(403);
  expect((await call(helper.url, "stop", origin)).status).toBe(404); // 읽기 요청으로는 작업을 시작할 수 없다
  expect((await call(helper.url, "remove", origin, "POST")).status).toBe(404);
  expect((await (await call(helper.url, "status")).json()).task).toBeNull();

  await helper.close();
  expect((await call(helper.url, "status")).status).toBe(502);
  const restarted = await startHelper(helper.port);
  expect((await call(helper.url, "stop", origin, "POST")).status).toBe(202);
  await restarted.close();
});
