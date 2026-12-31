import { ChildProcess, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createSystemServer, systemServerState } from "../scripts/system-server.mjs";

type History = { ok: boolean; finishedAt: string };
type Status = {
  running: boolean | null;
  task: { action: string; ok: boolean | null; output: string } | null;
  lastCollection: History | null;
};
type DailyStatus = { state: string; nextRunAt?: string | null; lastRun?: { startedAt: string; exitCode: number } | null };

let directory: string;
let historyFile: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "estate-system-"));
  historyFile = join(directory, "ApartmentPrice", "last-collection.json");
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function withSystem(exitCode: number, verify: (api: {
  origin: string;
  status: () => Promise<Status>;
  dailyStatus: () => Promise<DailyStatus>;
  run: (action: "collect" | "collect-gyeonggi" | "stop") => Promise<void>;
}) => Promise<void>, options: Parameters<typeof createSystemServer>[0] = {}) {
  const server = await createSystemServer({
    historyFile,
    startWorker: () => spawn(process.execPath, ["-e", `process.exitCode = ${exitCode}`]),
    checkApp: async () => true,
    ...options,
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("관리 서버 주소를 확인할 수 없습니다.");
    const origin = `http://127.0.0.1:${address.port}`;
    const page = await (await fetch(origin)).text();
    const token = page.match(/name="system-token" content="([^"]+)"/)?.[1];
    if (!token) throw new Error("관리 화면의 인증 정보를 확인할 수 없습니다.");
    const headers = { "x-estate-system-token": token };
    const status = async (): Promise<Status> => {
      const response = await fetch(origin + "/api/status", { headers });
      expect(response.status).toBe(200);
      return response.json();
    };
    const dailyStatus = async (): Promise<DailyStatus> => {
      const response = await fetch(origin + "/api/daily-collection", { headers });
      expect(response.status).toBe(200);
      return response.json();
    };
    const run = async (action: "collect" | "collect-gyeonggi" | "stop") => {
      const response = await fetch(`${origin}/api/${action}`, { method: "POST", headers: { ...headers, Origin: origin } });
      expect(response.status).toBe(202);
      await expect.poll(async () => (await status()).task, { timeout: 3000 }).toMatchObject({
        action, ok: exitCode === 0,
      });
    };
    await verify({ origin, status, dailyStatus, run });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("마지막 수집 성공과 실패, 종료 시각을 저장하고 관리 서버를 다시 시작해도 복원한다", async () => {
  let success: History | null = null;
  await withSystem(0, async ({ status, run }) => {
    expect((await status()).lastCollection).toBeNull();
    await run("collect");
    success = (await status()).lastCollection;
    expect(success).toEqual({ ok: true, finishedAt: expect.any(String) });
    expect(JSON.parse(await readFile(historyFile, "utf8"))).toEqual(success);
    await run("stop");
    expect((await status()).lastCollection).toEqual(success);
  });

  let failure: History | null = null;
  await withSystem(1, async ({ status, run }) => {
    expect(await status()).toMatchObject({ task: null, lastCollection: success });
    await run("collect");
    failure = (await status()).lastCollection;
    expect(failure).toEqual({ ok: false, finishedAt: expect.any(String) });
  });

  await withSystem(0, async ({ status }) => {
    expect(await status()).toMatchObject({ task: null, lastCollection: failure });
  });
});

test("경기 수집도 마지막 수집 결과로 남긴다", async () => {
  await withSystem(0, async ({ status, run }) => {
    await run("collect-gyeonggi");
    expect((await status()).lastCollection).toMatchObject({ ok: true });
  });
});

test("저장할 수 없어도 현재 수집 결과와 저장 오류를 관리 화면에 제공한다", async () => {
  await writeFile(join(directory, "ApartmentPrice"), "경로를 가로막는 파일");
  await withSystem(0, async ({ status, run }) => {
    await run("collect");
    const result = await status();
    expect(result.lastCollection).toMatchObject({ ok: true });
    expect(result.task?.output).toContain("마지막 수집 결과를 파일에 저장하지 못했습니다.");
  });
});

test("백그라운드 DB가 출력 파이프를 열어 둬도 수집 종료와 마지막 로그를 기록한다", async () => {
  const startWorker = () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdio: ChildProcessWithoutNullStreams["stdio"] = [stdin, stdout, stderr, null, null];
    const worker = Object.assign(new ChildProcess(), { stdin, stdout, stderr, stdio });
    setImmediate(() => {
      worker.stdout.write("지도 좌표 갱신 완료\n");
      worker.emit("exit", 0, null);
    });
    return worker;
  };
  await withSystem(0, async ({ status, run }) => {
    await run("collect");
    const result = await status();
    expect(result.task?.output).toContain("지도 좌표 갱신 완료");
    expect(result.lastCollection).toMatchObject({ ok: true });
  }, { startWorker });
});

test.each([0, 7])("예약 작업의 다음 실행, 마지막 시각과 결과 코드 %i를 전달한다", async (exitCode) => {
  const schedule = {
    state: "ready",
    nextRunAt: "2026-12-30T19:17:00.000Z",
    lastRun: { startedAt: "2026-12-29T19:17:00.000Z", exitCode },
  };
  await withSystem(0, async ({ status, dailyStatus }) => {
    expect(await dailyStatus()).toEqual(schedule);
    expect((await status()).lastCollection).toBeNull();
  }, { checkDailyCollection: async () => schedule });
});

test("예약 조회에 실패해도 앱 상태는 정상으로 표시한다", async () => {
  await withSystem(0, async ({ status, dailyStatus }) => {
    expect(await dailyStatus()).toEqual({ state: "unavailable" });
    expect((await status()).running).toBe(true);
  }, { checkDailyCollection: async () => { throw new Error("예약 정보 조회 실패"); } });
});

test("예전 코드로 켜진 관리 서버만 교체 대상으로 보고, 수집 중이면 건드리지 않는다", async () => {
  await withSystem(0, async ({ origin }) => expect(await systemServerState(origin)).toBe("current"));
  await withSystem(0, async ({ origin }) => expect(await systemServerState(origin)).toBe("stale"), { version: "old" });
  await withSystem(0, async ({ origin }) => {
    const token = (await (await fetch(origin)).text()).match(/name="system-token" content="([^"]+)"/)![1]!;
    await fetch(`${origin}/api/collect`, { method: "POST", headers: { "x-estate-system-token": token, Origin: origin } });
    expect(await systemServerState(origin)).toBe("busy");
  }, { version: "old", startWorker: () => spawn(process.execPath, ["-e", "setTimeout(() => {}, 1500)"]) });
  expect(await systemServerState("http://127.0.0.1:9/")).toBe("none");
});
