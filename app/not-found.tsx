import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <h1>찾는 페이지가 없습니다</h1>
      <p><Link href="/">단지 검색으로 돌아가기</Link></p>
    </main>
  );
}
