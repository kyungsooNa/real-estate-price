"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HELPER_URL } from "../../src/local-system";

type Action = "update" | "stop" | "collect" | "collect-gyeonggi";
interface Status {
  task: { action: Action; ok: boolean | null; output: string } | null;
  lastCollection: { ok: boolean; finishedAt: string } | null;
}
interface Daily {
  state: string;
  nextRunAt?: string | null;
  lastRun?: { startedAt: string; exitCode: number } | null;
}

const WORKING: Record<Action, string> = {
  update: "최신 코드를 준비하는 중입니다. 그동안 앱을 계속 쓸 수 있고, 마지막에 잠깐 끊겼다가 새 화면으로 돌아옵니다.",
  stop: "앱을 끄는 중입니다.",
  collect: "서울과 이미 수집한 지역의 실거래가를 수집하고 지도 좌표를 갱신하는 중입니다. 다른 화면을 봐도 계속됩니다.",
  "collect-gyeonggi": "경기 47개 시·군·구의 실거래가를 수집하고 지도 좌표를 갱신하는 중입니다. 다른 화면을 봐도 계속됩니다.",
};
const time = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" });
const at = (iso: string) => `${time.format(new Date(iso))} (한국 시간)`;

export function SystemPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  /** helper: 앱은 켜져 있지만 도우미가 없다. app: 앱 자체와 연결이 끊겼다. */
  const [lost, setLost] = useState<"helper" | "app" | null>(null);
  const [requested, setRequested] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  const log = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let wasLost = false;
    let updating = false;
    async function poll() {
      try {
        const response = await fetch("/api/system/status");
        if (stopped) return;
        if (response.ok) {
          const next: Status = await response.json();
          // 앱이 다시 켜졌으면 새 코드의 화면을 받는다. 금방 켜지면 끊긴 것을 모를 수 있어 작업이 끝났는지도 본다.
          const done = updating && next.task?.ok !== null && next.task?.ok !== false;
          if (wasLost || done) return location.reload();
          updating = next.task?.action === "update" && next.task.ok === null;
          setStatus(next);
          setRequested(null);
          setLost(null);
        } else setLost("helper");
      } catch {
        if (stopped) return;
        wasLost = true;
        setLost("app");
      }
      timer = setTimeout(poll, 1500);
    }
    async function pollDaily() {
      const response = await fetch("/api/system/daily-collection").catch(() => null);
      if (!stopped) setDaily(response?.ok ? await response.json() : { state: "unavailable" });
    }
    void poll();
    void pollDaily();
    const dailyTimer = setInterval(pollDaily, 30_000);
    return () => { stopped = true; clearTimeout(timer); clearInterval(dailyTimer); };
  }, []);

  const task = status?.task ?? null;
  const running = requested ?? (task?.ok === null ? task.action : null);
  const output = task?.output ?? "";
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [output]);

  async function start(action: Action) {
    setRequested(action);
    setFailed(false);
    const response = await fetch(`/api/system/${action}`, { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      setRequested(null);
      setFailed(true);
    }
  }
  const disabled = !status || lost !== null || running !== null;
  const button = (action: Action, label: string, primary = false) => (
    <button type="button" className={primary ? "button primary" : "button"} disabled={disabled} onClick={() => start(action)}>{label}</button>
  );
  const appOff = lost === "app";
  const appText = appOff
    ? running === "update" ? WORKING.update : running === "stop" ? "앱을 껐습니다." : "앱과 연결이 끊겼습니다."
    : running === "update" || running === "stop" ? WORKING[running] : task?.action === "update" && task.ok === false ? "업데이트하지 못했습니다. 아래 작업 기록을 확인해 주세요."
    : "앱이 켜져 있습니다.";

  return (
    <>
      {lost === "helper" && (
        <p className="notice">관리 도우미와 연결할 수 없습니다. 앱 폴더의 <strong>System.bat</strong>을 실행하면 다시 연결됩니다.</p>
      )}
      {failed && <p className="notice" role="alert">작업을 시작하지 못했습니다. 잠시 뒤 다시 눌러 주세요.</p>}

      <section className="card" aria-labelledby="app-title">
        <h2 id="app-title">앱</h2>
        <p role="status">{appText}</p>
        {appOff && running !== "update" && <p><a href={HELPER_URL}>앱을 다시 켜는 화면 열기</a></p>}
        <div className="actions">
          {button("update", "최신 코드 받아 재실행", true)}
          {button("stop", "앱 종료")}
        </div>
      </section>

      <section className="card" aria-labelledby="collect-title">
        <h2 id="collect-title">실거래가 수집</h2>
        <p className="muted">최근 3개월 수집은 서울 전체와 이미 수집한 다른 지역을 함께 갱신하고, 지난 달도 빠진 달부터 조금씩 받아 늦게 해제되거나 정정된 거래를 반영합니다.</p>
        <p role="status">
          {running === "collect" || running === "collect-gyeonggi" ? WORKING[running]
            : status?.lastCollection && `마지막 수동 수집 ${status.lastCollection.ok ? "완료" : "실패"} · ${at(status.lastCollection.finishedAt)}`}
        </p>
        <div className="actions">
          {button("collect", "최근 3개월 수집")}
          {button("collect-gyeonggi", "경기 36개월 수집 (처음 한 번)")}
          <Link href="/status">수집 현황 보기</Link>
        </div>
      </section>

      <section className="card" aria-labelledby="daily-title">
        <h2 id="daily-title">매일 자동 수집</h2>
        <DailyStatus daily={daily} />
      </section>

      {output && (
        <section className="card" aria-labelledby="log-title">
          <h2 id="log-title">작업 기록</h2>
          <pre ref={log} className="log" tabIndex={0} aria-labelledby="log-title">{output}</pre>
        </section>
      )}
    </>
  );
}

function DailyStatus({ daily }: { daily: Daily | null }) {
  if (!daily) return <p>예약 확인 중</p>;
  if (daily.state === "unregistered") return <p>자동 수집이 등록되지 않았습니다.</p>;
  if (daily.state === "unavailable") return <p>윈도우 예약 정보를 불러오지 못했습니다.</p>;
  return (
    <>
      <p>{daily.state === "disabled" ? "자동 수집이 꺼져 있습니다." : daily.nextRunAt ? `다음 실행 · ${at(daily.nextRunAt)}` : "다음 실행 시각 없음"}</p>
      <p>
        {daily.state === "running" ? "자동 수집 실행 중"
          : daily.lastRun ? `마지막 자동 수집 ${daily.lastRun.exitCode === 0 ? "성공" : `실패 (종료 코드 ${daily.lastRun.exitCode})`} · ${at(daily.lastRun.startedAt)} 시작`
          : "자동 수집 실행 기록 없음"}
      </p>
    </>
  );
}
