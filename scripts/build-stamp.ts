import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { BUILD_ERROR_FILE } from "../src/local-system";

const SOURCES = ["app", "src", "public", "package-lock.json", "next.config.ts", "tsconfig.json", ".env"];
const STAMP = join(".next", "estate-build.txt");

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

export function isBuilt(stamp: string, root = "."): boolean {
  try {
    return readFileSync(join(root, STAMP), "utf8") === stamp && existsSync(join(root, ".next", "BUILD_ID"));
  } catch {
    return false;
  }
}

/** 시스템 관리 화면이 개발 모드로 켜진 이유를 보여줄 수 있게 빌드 출력의 끝부분을 남긴다. */
export function saveBuildError(output: string, root = ".") {
  mkdirSync(join(root, ".next"), { recursive: true });
  writeFileSync(join(root, BUILD_ERROR_FILE), stripVTControlCharacters(output).trim().slice(-3000));
}

export function saveStamp(stamp: string, root = ".") {
  rmSync(join(root, BUILD_ERROR_FILE), { force: true });
  mkdirSync(dirname(join(root, STAMP)), { recursive: true });
  writeFileSync(join(root, STAMP), stamp);
}
