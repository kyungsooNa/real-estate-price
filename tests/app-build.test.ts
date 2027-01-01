import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { findBuild, idleDir, saveActive, saveStamp, sourceStamp } from "../scripts/app-build";

test("코드가 바뀌었을 때만 다시 빌드하고, 켜져 있는 앱이 쓰는 폴더는 피한다", () => {
  const root = mkdtempSync(join(tmpdir(), "estate-build-"));
  const write = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
  const built = () => findBuild(sourceStamp(root), root);
  try {
    write("app/page.tsx", "1");
    expect(built()).toBeUndefined();
    expect(idleDir(root)).toBe(".next-a");
    write(".next-a/cache/x", "");
    saveStamp(".next-a", sourceStamp(root), root);
    expect(built()).toBeUndefined(); // 빌드 결과가 없으면 표식만으로 믿지 않는다
    write(".next-a/BUILD_ID", "x");
    write("public/maplibre/worker.js", "x"); // 빌드할 때마다 덮어쓰는 파일
    expect(built()).toBe(".next-a");
    saveActive(".next-a", root);
    write("app/page.tsx", "12");
    expect(built()).toBeUndefined();
    expect(idleDir(root)).toBe(".next-b");
    saveActive("dev", root);
    expect(idleDir(root)).toBe(".next-a");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
