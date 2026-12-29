"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { findHref, groupDistricts, regionName, type Neighborhood } from "../src/regions";
import { districtLabel, DistrictOptions } from "./district-options";
import { LinkPending } from "./link-pending";

export function NeighborhoodPicker({ neighborhoods }: { neighborhoods: Neighborhood[] }) {
  const id = useId();
  const [selected, setSelected] = useState("");
  const codes = [...new Set(neighborhoods.map((n) => n.sggCd))];
  const district = codes.includes(selected) ? selected : groupDistricts(codes)[0]?.districts[0];
  if (!district) return null;
  const name = regionName(district);

  return (
    <>
      <div className="district-picker">
        <label htmlFor={id}>{districtLabel(codes)}</label>
        <select id={id} value={district} onChange={(event) => setSelected(event.target.value)}>
          <DistrictOptions codes={codes} />
        </select>
      </div>
      <nav className="chips" aria-label={`${name} 동네`}>
        <Link href={findHref(district)}>{name} 전체<LinkPending /></Link>
        {neighborhoods.filter((n) => n.sggCd === district).map(({ umdName }) => (
          <Link key={umdName} href={findHref(`${district}:${umdName}`)}>{umdName}<LinkPending /></Link>
        ))}
      </nav>
    </>
  );
}
