"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { regionName } from "../../src/regions";

type Neighborhood = { sggCd: string; umdName: string };

const byName = (a: string, b: string) => regionName(a).localeCompare(regionName(b), "ko-KR");

/** 구를 고르면 그 구의 동만 보여준다. 주소에는 전과 같이 region 하나로 들어간다. */
export function RegionFields({ region, neighborhoods }: { region: string; neighborhoods: Neighborhood[] }) {
  const [district, setDistrict] = useState(region.slice(0, 5));
  const [neighborhood, setNeighborhood] = useState(region.slice(6));
  const hidden = useRef<HTMLInputElement>(null);
  // 뒤로 가기로 되살아난 화면에는 떠나기 전에 바꾸던 값이 남아 요약과 어긋난다. 주소의 조건으로 되돌린다.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      hidden.current?.form?.reset();
      setDistrict(region.slice(0, 5));
      setNeighborhood(region.slice(6));
    };
    addEventListener("pageshow", restore);
    return () => removeEventListener("pageshow", restore);
  }, [region]);
  // 주소로 받은 지역이 목록에 없어도 다른 지역으로 바뀌어 보이지 않게 함께 넣는다.
  const districts = [...new Set([...neighborhoods.map((n) => n.sggCd), ...(district ? [district] : [])])].sort(byName);
  const names = neighborhoods.filter((n) => n.sggCd === district).map((n) => n.umdName);
  if (neighborhood && !names.includes(neighborhood)) names.push(neighborhood);

  return (
    <>
      <input ref={hidden} type="hidden" name="region" value={neighborhood ? `${district}:${neighborhood}` : district} />
      <label>자치구
        <select value={district} onChange={(e) => { setDistrict(e.target.value); setNeighborhood(""); }}>
          <option value="">전체</option>
          {districts.map((code) => <option key={code} value={code}>{regionName(code)}</option>)}
        </select>
      </label>
      <label>동
        <select value={neighborhood} disabled={!district} onChange={(e) => setNeighborhood(e.target.value)}>
          <option value="">{district ? "전체" : "구를 먼저 고르세요"}</option>
          {names.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
    </>
  );
}

/** 지도에 다 담지 못할 때 구를 골라 바로 좁힌다. */
export function DistrictJump({ options }: { options: { sggCd: string; href: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const sorted = [...options].sort((a, b) => byName(a.sggCd, b.sggCd));
  const [selected, setSelected] = useState("");
  return (
    <select
      className="district-jump" aria-label="지도에서 볼 자치구" value={selected} aria-busy={pending}
      onChange={(e) => {
        const next = sorted.find((o) => o.sggCd === e.target.value);
        if (!next) return;
        setSelected(next.sggCd);
        startTransition(() => router.push(next.href, { scroll: false }));
      }}
    >
      <option value="">자치구 고르기</option>
      {sorted.map((o) => <option key={o.sggCd} value={o.sggCd}>{regionName(o.sggCd)}</option>)}
    </select>
  );
}
