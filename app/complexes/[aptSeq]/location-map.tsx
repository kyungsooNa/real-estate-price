"use client";

import type { Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { LOCATION_SOURCE, openMap } from "../../open-map";

/** 단지 한 곳의 위치. 지도는 무거우므로 버튼을 누를 때 받는다. */
export function LocationMap({ name, lng, lat }: { name: string; lng: number; lat: number }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card">
      <div className="section-head">
        <h2>위치</h2>
        <button type="button" className="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "지도 닫기" : "지도 보기"}
        </button>
      </div>
      {open && <OpenedMap name={name} lng={lng} lat={lat} />}
    </section>
  );
}

function OpenedMap({ name, lng, lat }: { name: string; lng: number; lat: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<"배경" | "지도" | null>(null);

  useEffect(() => {
    let map: MapLibre | undefined;
    let closed = false;
    (async () => {
      const { Marker } = await import("maplibre-gl");
      if (closed) return;
      map = await openMap(box.current!, { center: [lng, lat], zoom: 15, maxZoom: 18 }, (failed) => setProblem(failed ? "배경" : null));
      if (closed) return map.remove();
      const pin = document.createElement("div");
      pin.className = "pin place";
      pin.textContent = name;
      new Marker({ element: pin, anchor: "bottom", offset: [0, -6] }).setLngLat([lng, lat]).addTo(map);
      pin.setAttribute("role", "img");
      pin.setAttribute("aria-label", `${name} 위치`);
    })().catch(() => !closed && setProblem("지도"));
    return () => {
      closed = true;
      map?.remove();
    };
  }, [name, lng, lat]);

  return (
    <>
      {problem && (
        <p className="notice" role="alert">
          {problem === "배경" ? "지도 배경을 불러오지 못했습니다." : "이 브라우저에서 지도를 열지 못했습니다."}
        </p>
      )}
      <div ref={box} className="map" hidden={problem === "지도"} />
      <p className="muted" style={{ marginTop: 8 }}>{LOCATION_SOURCE}</p>
    </>
  );
}
