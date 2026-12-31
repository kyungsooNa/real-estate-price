import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const APP_URL = "http://127.0.0.1:3000/";
export const SYSTEM_URL = "http://127.0.0.1:3001/";
const system = new URL(SYSTEM_URL);
const root = fileURLToPath(new URL("../", import.meta.url));
const worker = fileURLToPath(new URL("./system.ps1", import.meta.url));
const dailyStatusWorker = fileURLToPath(new URL("./daily-collection-status.ps1", import.meta.url));
const runFile = promisify(execFile);
const healthLabel = "estate-local-system";
const versionHeader = "x-estate-system-version";
/** 관리 서버의 코드와 화면. 켜져 있는 서버가 지금 파일과 다르면 바꿔 켠다. */
const versionFiles = [fileURLToPath(import.meta.url), fileURLToPath(new URL("./system.html", import.meta.url))];

async function currentVersion() {
  const hash = createHash("sha256");
  for (const file of versionFiles) hash.update(await readFile(file));
  return hash.digest("hex");
}
const runtimeUrl = new URL("estate-runtime.txt", APP_URL);
const localAppData = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
const collectionHistoryFile = join(localAppData, "ApartmentPrice", "last-collection.json");

export async function appReady() {
  try {
    const runtime = await fetch(runtimeUrl, { redirect: "error", signal: AbortSignal.timeout(3000) });
    if (runtime.ok) return (await runtime.text()).trim() === "real-estate-price";
    if (runtime.status !== 404) return false;
    // 이전 실행 버전에는 런타임 표식이 없어 홈페이지 제목으로 확인한다.
    const response = await fetch(APP_URL, { redirect: "error", signal: AbortSignal.timeout(5000) });
    return response.ok && (await response.text()).includes("<title>아파트 실거래가</title>");
  } catch {
    return false;
  }
}

async function systemReady() {
  try {
    const response = await fetch(new URL("health", system), { redirect: "error", signal: AbortSignal.timeout(600) });
    return response.ok && (await response.text()) === healthLabel;
  } catch {
    return false;
  }
}

export async function ensureSystemServer() {
  if (process.platform !== "win32") return false;
  if (await systemReady()) return true;

  const server = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    cwd: root, detached: true, windowsHide: true, stdio: "ignore",
  });
  server.on("error", () => {});
  server.unref();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await systemReady()) return true;
    await delay(200);
  }
  return false;
}

/** 켜져 있는 관리 서버의 상태. stale은 예전 코드로 켜져 있고 하는 일이 없다는 뜻이다. */
export async function systemServerState(url = SYSTEM_URL) {
  try {
    const signal = AbortSignal.timeout(12_000);
    const health = await fetch(new URL("health", url), { redirect: "error", signal });
    if (!health.ok || (await health.text()) !== healthLabel) return "none";
    if (health.headers.get(versionHeader) === await currentVersion()) return "current";
    const page = await (await fetch(url, { redirect: "error", signal })).text();
    const token = page.match(/name="system-token" content="([^"]+)"/)?.[1] ?? "";
    const status = await fetch(new URL("api/status", url), { headers: { "x-estate-system-token": token }, signal });
    // 하는 일이 있는지 알 수 없으면 끄지 않는다.
    if (!status.ok) return "busy";
    return (await status.json()).task?.ok === null ? "busy" : "stale";
  } catch {
    return "none";
  }
}

/** 예전 코드로 켜진 관리 서버를 새로 켠다. 수집처럼 하던 일이 있으면 waitMs까지만 기다리고 그대로 둔다. */
export async function replaceStaleSystemServer(waitMs = 0) {
  if (process.platform !== "win32") return false;
  const deadline = Date.now() + waitMs;
  let state = await systemServerState();
  while (state === "busy" && Date.now() < deadline) {
    await delay(1000);
    state = await systemServerState();
  }
  if (state !== "stale") return false;
  const stop = `$ErrorActionPreference = 'Stop'
$listener = Get-NetTCPConnection -LocalPort ${system.port} -State Listen | Select-Object -First 1
$server = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
if ($server.Name -ne 'node.exe' -or $server.CommandLine -notmatch 'system-server\.mjs') { exit 1 }
Stop-Process -Id $server.ProcessId -Force`;
  try {
    await runFile("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", stop], { windowsHide: true, timeout: 20_000 });
  } catch {
    return false;
  }
  const stopped = Date.now() + 5000;
  while (await systemReady() && Date.now() < stopped) await delay(200);
  return ensureSystemServer();
}

/** 앱이 켜져 있으면 앱 안의 화면을, 꺼져 있으면 앱을 다시 켤 수 있는 이 서버의 화면을 연다. */
async function openSystemPage() {
  const url = await appReady() ? new URL("system", APP_URL).href : SYSTEM_URL;
  const opened = spawnSync(`start "" "${url}"`, { shell: true, windowsHide: true });
  if (opened.status !== 0) console.log(`브라우저에서 ${url}을 열어 주세요.`);
}

async function readLastCollection(file) {
  try {
    const record = JSON.parse(await readFile(file, "utf8"));
    if (typeof record?.ok === "boolean" && typeof record.finishedAt === "string" &&
        Number.isFinite(Date.parse(record.finishedAt))) {
      return { ok: record.ok, finishedAt: record.finishedAt };
    }
  } catch {
    // 기록이 없거나 읽을 수 없어도 작업을 시작할 수 있다.
  }
  return null;
}

async function saveLastCollection(file, record) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(record));
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

function spawnWorker(action) {
  return spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", worker, "-Action", action], {
    cwd: root, windowsHide: true,
  });
}

async function checkWindowsDailyCollection() {
  if (process.platform !== "win32") return { state: "unavailable" };
  const { stdout } = await runFile("powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-File", dailyStatusWorker,
  ], { cwd: root, windowsHide: true, timeout: 6000, maxBuffer: 32_768 });
  return JSON.parse(stdout);
}

export async function createSystemServer({
  historyFile = collectionHistoryFile, startWorker = spawnWorker, checkApp = appReady,
  checkDailyCollection = checkWindowsDailyCollection, version = "",
} = {}) {
  const token = randomUUID();
  version ||= await currentVersion();
  const page = (await readFile(new URL("./system.html", import.meta.url), "utf8")).replaceAll("SYSTEM_NONCE", token);
  let task = null;
  let lastCollection = await readLastCollection(historyFile);
  let dailyCollectionCheck;
  let dailyCollectionExpires = 0;
  const actions = new Map([["/api/update", "update"], ["/api/stop", "stop"], ["/api/collect", "collect"],
    ["/api/collect-gyeonggi", "collect-gyeonggi"]]);

  function dailyCollectionStatus() {
    if (!dailyCollectionCheck || Date.now() >= dailyCollectionExpires) {
      dailyCollectionExpires = Date.now() + 8000;
      dailyCollectionCheck = checkDailyCollection().catch(() => ({ state: "unavailable" }));
    }
    return dailyCollectionCheck;
  }

  function run(action) {
    const result = { action, ok: null, output: "" };
    task = result;
    const child = startWorker(action);
    const append = (text) => { result.output = (result.output + text).slice(-12000); };
    const streams = [child.stdout, child.stderr];
    for (const stream of streams) {
      stream.setEncoding("utf8").on("data", append);
    }
    const closed = new Promise((resolve) => { child.once("close", resolve); });
    let finishing = false;
    async function finish(code) {
      if (finishing) return;
      finishing = true;
      // 백그라운드 DB가 로그 파이프를 물려받으면 작업이 끝나도 close가 오지 않을 수 있다.
      await Promise.race([closed, delay(500, undefined, { ref: false })]);
      for (const stream of streams) stream.destroy();
      const ok = code === 0;
      if (action === "collect" || action === "collect-gyeonggi") {
        const record = { ok, finishedAt: new Date().toISOString() };
        try {
          await saveLastCollection(historyFile, record);
        } catch {
          append("\n마지막 수집 결과를 파일에 저장하지 못했습니다.\n");
        }
        lastCollection = record;
      }
      result.ok = ok;
    }
    child.once("error", (error) => { append(error.message); void finish(null); });
    child.once("exit", (code) => { void finish(code); });
  }

  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    const host = `${system.hostname}:${server.address().port}`;
    if (request.headers.host !== host) return response.writeHead(403).end();

    if (request.method === "GET" && request.url === "/health") {
      return response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", [versionHeader]: version }).end(healthLabel);
    }
    if (request.method === "GET" && request.url === "/") {
      response.setHeader("Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${token}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`);
      return response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    }
    if (request.headers["x-estate-system-token"] !== token) return response.writeHead(403).end();

    if (request.method === "GET" && request.url === "/api/status") {
      const running = task?.ok === null ? null : await checkApp();
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      return response.end(JSON.stringify({ running, task, lastCollection }));
    }
    if (request.method === "GET" && request.url === "/api/daily-collection") {
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      return response.end(JSON.stringify(await dailyCollectionStatus()));
    }
    if (request.method === "POST") {
      if (request.headers.origin !== `http://${host}`) return response.writeHead(403).end();
      const action = actions.get(request.url);
      if (!action) return response.writeHead(404).end();
      if (task?.ok === null) return response.writeHead(409).end();
      run(action);
      return response.writeHead(202).end();
    }
    response.writeHead(404).end();
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.includes("--open")) {
    if (await ensureSystemServer()) {
      await replaceStaleSystemServer();
      await openSystemPage();
    } else {
      console.error(`시스템 관리 화면을 시작하지 못했습니다. ${SYSTEM_URL}`);
      process.exitCode = 1;
    }
  } else if (process.platform === "win32") {
    const server = await createSystemServer();
    server.listen(Number(system.port), system.hostname);
  }
}
