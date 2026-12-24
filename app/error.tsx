"use client";

export default function ErrorPage() {
  return (
    <main>
      <h1>데이터를 불러오지 못했습니다</h1>
      <p className="muted">잠시 후 다시 시도해 주세요.</p>
      <div className="search"><button onClick={() => window.location.reload()}>다시 시도</button></div>
    </main>
  );
}
