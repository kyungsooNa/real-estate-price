import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { isBuilt, saveStamp, sourceStamp } from "../scripts/build-stamp";

test("코드가 바뀌었을 때만 다시 빌드하고, 빌드가 덮어쓰는 지도 파일은 무시한다", () => {
  const root = mkdtempSync(join(tmpdir(), "estate-build-"));
  const write = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
  try {
    write("app/page.tsx", "1");
    const first = sourceStamp(root);
    expect(isBuilt(first, root)).toBe(false);
    saveStamp(first, root);
    expect(isBuilt(first, root)).toBe(false); // 빌드 결과가 없으면 표식만으로 믿지 않는다
    write(".next/BUILD_ID", "x");
    write("public/maplibre/worker.js", "x");
    expect(isBuilt(sourceStamp(root), root)).toBe(true);
    write("app/page.tsx", "12");
    expect(isBuilt(sourceStamp(root), root)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
