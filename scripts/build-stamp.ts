import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const SOURCES = ["app", "src", "public", "package-lock.json", "tsconfig.json", ".env"];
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

export function saveStamp(stamp: string, root = ".") {
  mkdirSync(dirname(join(root, STAMP)), { recursive: true });
  writeFileSync(join(root, STAMP), stamp);
}
