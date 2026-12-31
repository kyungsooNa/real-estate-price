import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { isBuilt, saveBuildError, saveStamp, sourceStamp } from "./build-stamp";
import { APP_URL, appReady, ensureSystemServer, replaceStaleSystemServer } from "./system-server.mjs";

const { hostname, port } = new URL(APP_URL);

function openBrowser() {
  console.log(`아파트 실거래가 · ${APP_URL}`);
  if (process.platform === "win32" && process.env.ESTATE_SKIP_BROWSER !== "1" &&
      spawnSync(`start "" "${APP_URL}"`, { shell: true, windowsHide: true }).status !== 0) {
    console.log("브라우저가 열리지 않으면 위 주소를 주소창에 입력해 주세요.");
  }
}

/**
 * 개발 서버는 화면을 처음 열 때마다 코드를 변환해 느리므로, 미리 빌드한 앱을 켠다. 빌드는 코드가 바뀌었을 때만 한다.
 * 빌드에 실패하면 앱을 못 쓰는 것보다 느린 편이 나으므로 개발 서버로 켠다.
 */
function prepareApp(env: NodeJS.ProcessEnv): "start" | "dev" {
  const run = (script: string) => spawnSync(`npm run -s ${script}`, { shell: true, stdio: "inherit", env }).status === 0;
  if (!run("db:migrate")) console.log("DB를 최신 구조로 맞추지 못했습니다. DB가 켜져 있는지 확인해 주세요.");
  const stamp = `${sourceStamp()} ${env.ESTATE_LOCAL_SYSTEM}`;
  if (isBuilt(stamp)) return "start";
  console.log("바뀐 코드로 앱을 준비합니다. 1분 정도 걸릴 수 있습니다.");
  const build = spawnSync("npm run -s build", { shell: true, encoding: "utf8", env: { ...env, ESTATE_LOCAL_BUILD: "1" } });
  const output = `${build.stdout ?? ""}${build.stderr ?? ""}${build.error?.message ?? ""}`;
  console.log(output);
  if (build.status !== 0) {
    saveBuildError(output);
    console.log("앱을 빌드하지 못해 개발 모드로 켭니다. 화면을 여는 속도가 느릴 수 있습니다.");
    return "dev";
  }
  saveStamp(stamp);
  return "start";
}

const showSystemLink = await ensureSystemServer();
if (await appReady()) {
  openBrowser();
  await replaceStaleSystemServer();
} else {
  const env = { ...process.env, ESTATE_LOCAL_SYSTEM: showSystemLink ? "1" : "" };
  const server = spawn(`npm run -s ${prepareApp(env)} -- --hostname ${hostname} --port ${port}`, {
    shell: true, stdio: "inherit", env,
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
