import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { BUILD_ERROR_FILE } from "../src/local-system";

const SOURCES = ["app", "src", "public", "package-lock.json", "next.config.ts", "tsconfig.json", ".env"];
/** 빌드를 번갈아 두는 폴더. 켜져 있는 앱이 쓰는 폴더는 건드리지 않고 다른 쪽에 새로 빌드한다. */
export const BUILD_DIRS = [".next-a", ".next-b"];
/** 마지막으로 켠 앱이 쓰는 빌드 폴더를 적어 두는 파일 */
const ACTIVE = ".next-active";
const STAMP = "estate-build.txt";

/** 빌드에 들어가는 파일들의 이름·크기·수정 시각. 내용을 읽지 않아 켤 때마다 확인해도 빠르다. */
export function sourceStamp(root = "."): string {
  const hash = createHash("sha256");
  for (const source of SOURCES) {
    const path = join(root, source);
    if (!existsSync(path)) continue;
    const files = statSync(path).isDirectory()
      ? readdirSync(path, { recursive: true, encoding: "utf8" }).filter((f) => !f.startsWith("maplibre")).sort().map((f) => join(path, f))
      : [path];
    for (const file of files) {
      const info = statSync(file);
      if (info.isFile()) hash.update(`${file}|${info.size}|${info.mtimeMs}\n`);
    }
  }
  return hash.digest("hex");
}

/** 시스템 관리 화면이 개발 모드로 켜진 이유를 보여줄 수 있게 빌드 출력의 끝부분을 남긴다. */
function saveBuildError(output: string) {
  mkdirSync(dirname(BUILD_ERROR_FILE), { recursive: true });
  writeFileSync(BUILD_ERROR_FILE, stripVTControlCharacters(output).trim().slice(-3000));
}

/** 지금 코드로 빌드한 폴더. 없으면 undefined */
export function findBuild(stamp: string, root = "."): string | undefined {
  return BUILD_DIRS.find((dir) => read(join(root, dir, STAMP)) === stamp && existsSync(join(root, dir, "BUILD_ID")));
}

export const saveStamp = (dir: string, stamp: string, root = ".") => writeFileSync(join(root, dir, STAMP), stamp);
export const saveActive = (dir: string, root = ".") => writeFileSync(join(root, ACTIVE), dir);
/** 새로 빌드할 폴더: 마지막으로 켠 앱이 쓰지 않는 쪽 */
export const idleDir = (root = ".") => BUILD_DIRS.find((dir) => dir !== read(join(root, ACTIVE)))!;

function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** 지금 코드로 빌드한 폴더를 돌려준다. 이미 있으면 그대로 쓰고, 빌드하지 못하면 이유를 남기고 undefined를 돌려준다. */
export function buildApp(env: NodeJS.ProcessEnv): string | undefined {
  const stamp = `${sourceStamp()} ${env.ESTATE_LOCAL_SYSTEM}`;
  const built = findBuild(stamp);
  if (built) return built;
  const dir = idleDir();
  console.log("바뀐 코드로 앱을 준비합니다. 1분 정도 걸릴 수 있습니다.");
  const build = spawnSync("npm run -s build", {
    shell: true, encoding: "utf8", env: { ...env, ESTATE_LOCAL_BUILD: "1", ESTATE_DIST_DIR: dir },
  });
  const output = `${build.stdout ?? ""}${build.stderr ?? ""}${build.error?.message ?? ""}`;
  console.log(output);
  if (build.status !== 0) {
    saveBuildError(output);
    return undefined;
  }
  saveStamp(dir, stamp);
  return dir;
}
