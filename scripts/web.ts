import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { APP_URL, appReady, ensureSystemServer, replaceStaleSystemServer } from "./system-server.mjs";

const { hostname, port } = new URL(APP_URL);

function openBrowser() {
  console.log(`아파트 실거래가 · ${APP_URL}`);
  if (process.platform === "win32" && process.env.ESTATE_SKIP_BROWSER !== "1" &&
      spawnSync(`start "" "${APP_URL}"`, { shell: true, windowsHide: true }).status !== 0) {
    console.log("브라우저가 열리지 않으면 위 주소를 주소창에 입력해 주세요.");
  }
}

const showSystemLink = await ensureSystemServer();
if (await appReady()) {
  openBrowser();
  await replaceStaleSystemServer();
} else {
  const server = spawn(`npm run -s dev -- --hostname ${hostname} --port ${port}`, {
    shell: true, stdio: "inherit",
    env: { ...process.env, ESTATE_LOCAL_SYSTEM: showSystemLink ? "1" : "" },
  });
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
  if (ready) {
    openBrowser();
    // 관리 화면에서 누른 재실행이면 그 작업이 끝나기를 기다렸다가, 새 코드의 관리 화면으로 바꾼다.
    void replaceStaleSystemServer(30_000);
  }
  if (!ready && !ended) console.log(`앱이 아직 준비되지 않았습니다. 서버 출력과 ${APP_URL}을 확인해 주세요.`);
  process.exitCode = await finished;
}
