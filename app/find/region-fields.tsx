"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PROVINCES, type Neighborhood } from "../../src/regions";
import { districtLabel, DistrictOptions } from "../district-options";

/** '41' | '41135' | '41135:정자동' */
const parse = (region: string) => ({
  province: region.slice(0, 2),
  district: region.length >= 5 ? region.slice(0, 5) : "",
  neighborhood: region.slice(6),
});

/** 넓은 지역부터 고르고, 고른 지역 안의 것만 보여준다. 주소에는 region 하나로 들어간다. */
export function RegionFields({ region, neighborhoods }: { region: string; neighborhoods: Neighborhood[] }) {
  const [{ province, district, neighborhood }, setValue] = useState(() => parse(region));
  const hidden = useRef<HTMLInputElement>(null);
  // 뒤로 가기로 되살아난 화면에는 떠나기 전에 바꾸던 값이 남아 요약과 어긋난다. 주소의 조건으로 되돌린다.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      hidden.current?.form?.reset();
      setValue(parse(region));
    };
    addEventListener("pageshow", restore);
    return () => removeEventListener("pageshow", restore);
  }, [region]);

  // 주소로 받은 지역이 목록에 없어도 다른 지역으로 바뀌어 보이지 않게 함께 넣는다.
  const codes = [...new Set([...neighborhoods.map((n) => n.sggCd), ...(district ? [district] : [])])];
  const provinces = [...new Set([...codes.map((code) => code.slice(0, 2)), ...(province ? [province] : [])])].sort();
  const single = provinces.length <= 1;
  const districts = single ? codes : codes.filter((code) => code.startsWith(province));
  const names = neighborhoods.filter((n) => n.sggCd === district).map((n) => n.umdName);
  if (neighborhood && !names.includes(neighborhood)) names.push(neighborhood);

  const label = districtLabel(single || province ? districts : codes);

  return (
    <>
      <input
        ref={hidden} type="hidden" name="region"
        value={neighborhood ? `${district}:${neighborhood}` : district || (single ? "" : province)}
      />
      <div className={single ? "region" : "region full"}>
        {!single && (
          <label>시·도
            <select value={province} onChange={(e) => setValue(parse(e.target.value))}>
              <option value="">전체</option>
              {provinces.map((code) => <option key={code} value={code}>{PROVINCES[code] ?? code}</option>)}
            </select>
          </label>
        )}
        <label>{label}
          <select
            value={district} disabled={!single && !province}
            onChange={(e) => setValue({ province: single ? "" : province, district: e.target.value, neighborhood: "" })}
          >
            <option value="">{single || province ? "전체" : "시·도 먼저"}</option>
            {(single || province) && districts.length > 0 && <DistrictOptions codes={districts} short={!single} />}
          </select>
        </label>
      </div>
      <label className={single ? undefined : "full"}>동
        <select value={neighborhood} disabled={!district} onChange={(e) => setValue({ province, district, neighborhood: e.target.value })}>
          <option value="">{district ? "전체" : `${label} 먼저`}</option>
          {names.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
    </>
  );
}

/** 지도에 다 담지 못할 때 지역을 골라 바로 좁힌다. */
export function DistrictJump({ options }: { options: { sggCd: string; href: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState("");
  const codes = options.map((o) => o.sggCd);
  const label = districtLabel(codes);
  return (
    <select
      className="district-jump" aria-label={`지도에서 볼 ${label}`} value={selected} aria-busy={pending}
      onChange={(e) => {
        const next = options.find((o) => o.sggCd === e.target.value);
        if (!next) return;
        setSelected(next.sggCd);
        startTransition(() => router.push(next.href, { scroll: false }));
      }}
    >
      <option value="">{label} 고르기</option>
      <DistrictOptions codes={codes} />
    </select>
  );
}
