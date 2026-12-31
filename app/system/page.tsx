import { readFile } from "node:fs/promises";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BUILD_ERROR_FILE } from "../../src/local-system";
import { SystemPanel } from "./system-panel";

export const metadata: Metadata = { title: "시스템 관리" };
export const dynamic = "force-dynamic";

/** 이 PC에서 켰을 때만 있는 화면. 배포한 곳에서는 없는 주소다. */
export default async function SystemPage() {
  if (process.env.ESTATE_LOCAL_SYSTEM !== "1") notFound();
  const slow = process.env.NODE_ENV === "development";
  const reason = slow ? await readFile(BUILD_ERROR_FILE, "utf8").catch(() => "") : "";
  return (
    <main>
      <h1>시스템 관리</h1>
      <p className="muted">이 PC에서 앱을 켜고 끄고, 실거래가를 수집합니다.</p>
      {slow && (
        <div className="notice">
          <p>앱을 빌드하지 못해 <strong>개발 모드</strong>로 켜져 있습니다. 화면을 여는 속도가 느릴 수 있습니다.</p>
          {reason && <details><summary>빌드하지 못한 이유</summary><pre className="log" tabIndex={0}>{reason}</pre></details>}
        </div>
      )}
      <SystemPanel />
    </main>
  );
}
