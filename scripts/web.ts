import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const HOST = "127.0.0.1";
const PORT = 3000;
const URL = `http://${HOST}:${PORT}/`;

async function appReady(): Promise<boolean> {
  try {
    const response = await fetch(URL, { redirect: "error", signal: AbortSignal.timeout(2000) });
    return response.ok && (await response.text()).includes("<title>아파트 실거래가</title>");
  } catch {
    return false;
  }
}

function openBrowser() {
  console.log(`아파트 실거래가 · ${URL}`);
  if (process.platform === "win32" && spawnSync(`start "" "${URL}"`, { shell: true, windowsHide: true }).status !== 0) {
    console.log("브라우저가 열리지 않으면 위 주소를 주소창에 입력해 주세요.");
  }
}

if (await appReady()) {
  openBrowser();
} else {
  const server = spawn(`npm run -s dev -- --hostname ${HOST} --port ${PORT}`, { shell: true, stdio: "inherit" });
  let ended = false;
  const finished = new Promise<number>((resolve) => {
    server.once("error", (error) => {
      console.error(`웹 서버를 시작하지 못했습니다. ${error.message}`);
      ended = true;
      resolve(1);
    });
    server.once("close", (code) => {
      ended = true;
      resolve(code ?? 1);
    });
  });
  const deadline = Date.now() + 60_000;
  let ready = false;
  while (!ended && Date.now() < deadline) {
    ready = await appReady();
    if (ready || ended) break;
    await delay(750);
  }
  if (ready) openBrowser();
  else if (!ended) console.log(`앱이 아직 준비되지 않았습니다. 서버 출력과 ${URL}을 확인해 주세요.`);
  process.exitCode = await finished;
}
