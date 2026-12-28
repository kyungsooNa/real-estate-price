"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { regionName } from "../src/regions";
import { LinkPending } from "./link-pending";

type Neighborhood = { sggCd: string; umdName: string };

const findHref = (region: string) => `/find?${new URLSearchParams({ region, area: "", months: "12" })}`;

export function NeighborhoodPicker({ neighborhoods }: { neighborhoods: Neighborhood[] }) {
  const id = useId();
  const [selected, setSelected] = useState("");
  const grouped = new Map<string, string[]>();
  for (const { sggCd, umdName } of neighborhoods) {
    const names = grouped.get(sggCd);
    if (names) names.push(umdName);
    else grouped.set(sggCd, [umdName]);
  }
  const districts = [...grouped.keys()].sort((a, b) => regionName(a).localeCompare(regionName(b), "ko-KR"));
  const district = grouped.has(selected) ? selected : districts[0];
  if (!district) return null;
  const name = regionName(district);

  return (
    <>
      <div className="district-picker">
        <label htmlFor={id}>자치구</label>
        <select id={id} value={district} onChange={(event) => setSelected(event.target.value)}>
          {districts.map((code) => <option key={code} value={code}>{regionName(code)}</option>)}
        </select>
      </div>
      <nav className="chips" aria-label={`${name} 동네`}>
        <Link href={findHref(district)}>{name} 전체<LinkPending /></Link>
        {grouped.get(district)?.map((neighborhood) => (
          <Link key={neighborhood} href={findHref(`${district}:${neighborhood}`)}>
            {neighborhood}<LinkPending />
          </Link>
        ))}
      </nav>
    </>
  );
}
