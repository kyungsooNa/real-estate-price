import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const APP_URL = "http://127.0.0.1:3000/";
export const SYSTEM_URL = "http://127.0.0.1:3001/";
const system = new URL(SYSTEM_URL);
const root = fileURLToPath(new URL("../", import.meta.url));
const worker = fileURLToPath(new URL("./system.ps1", import.meta.url));
const healthLabel = "estate-local-system";
const runtimeUrl = new URL("estate-runtime.txt", APP_URL);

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

function openSystemPage() {
  const opened = spawnSync(`start "" "${SYSTEM_URL}"`, { shell: true, windowsHide: true });
  if (opened.status !== 0) console.log(`브라우저에서 ${SYSTEM_URL}을 열어 주세요.`);
}

async function serve() {
  const token = randomUUID();
  const page = (await readFile(new URL("./system.html", import.meta.url), "utf8")).replaceAll("SYSTEM_NONCE", token);
  let task = null;
  const actions = new Map([["/api/update", "update"], ["/api/stop", "stop"], ["/api/collect", "collect"]]);

  function run(action) {
    const result = { action, ok: null, output: "" };
    task = result;
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", worker, "-Action", action], {
      cwd: root, windowsHide: true,
    });
    const append = (text) => { result.output = (result.output + text).slice(-12000); };
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", append);
    }
    child.once("error", (error) => { append(error.message); result.ok = false; });
    child.once("exit", (code) => { result.ok = code === 0; });
  }

  createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    if (request.headers.host !== system.host) return response.writeHead(403).end();

    if (request.method === "GET" && request.url === "/health") {
      return response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(healthLabel);
    }
    if (request.method === "GET" && request.url === "/") {
      response.setHeader("Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${token}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`);
      return response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    }
    if (request.headers["x-estate-system-token"] !== token) return response.writeHead(403).end();

    if (request.method === "GET" && request.url === "/api/status") {
      const running = task?.ok === null ? null : await appReady();
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      return response.end(JSON.stringify({ running, task }));
    }
    if (request.method === "POST") {
      if (request.headers.origin !== system.origin) return response.writeHead(403).end();
      const action = actions.get(request.url);
      if (!action) return response.writeHead(404).end();
      if (task?.ok === null) return response.writeHead(409).end();
      run(action);
      return response.writeHead(202).end();
    }
    response.writeHead(404).end();
  }).listen(Number(system.port), system.hostname);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.includes("--open")) {
    if (await ensureSystemServer()) openSystemPage();
    else {
      console.error(`시스템 관리 화면을 시작하지 못했습니다. ${SYSTEM_URL}`);
      process.exitCode = 1;
    }
  } else if (process.platform === "win32") {
    await serve();
  }
}
