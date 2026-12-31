import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SystemPanel } from "./system-panel";

export const metadata: Metadata = { title: "시스템 관리" };
export const dynamic = "force-dynamic";

/** 이 PC에서 켰을 때만 있는 화면. 배포한 곳에서는 없는 주소다. */
export default function SystemPage() {
  if (process.env.ESTATE_LOCAL_SYSTEM !== "1") notFound();
  return (
    <main>
      <h1>시스템 관리</h1>
      <p className="muted">이 PC에서 앱을 켜고 끄고, 실거래가를 수집합니다.</p>
      <SystemPanel />
    </main>
  );
}
