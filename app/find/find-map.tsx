"use client";

import type { Map as MapLibre, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { formatShortAmount } from "../../src/format";
import { clusterByScreen } from "../../src/map-cluster";
import type { FoundArea, Location } from "../../src/queries";
import { LOCATION_SOURCE, openMap } from "../open-map";
import { FoundItem, type Budget } from "./found-item";

/** 이보다 확대해도 겹치면 더 확대하지 않고 목록으로 보여준다. */
const MAX_ZOOM = 17;

interface Place {
  location: Location;
  /** 한 단지의 조건에 맞는 면적들. 정렬 순서를 유지한다. */
  results: FoundArea[];
}

export function FindMap({ results, locations, budget, preview = false }: {
  results: FoundArea[]; locations: Location[]; budget: Budget; preview?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** 단지마다 지금 지도에 그려진 표지. 확대하면 다시 그려진다. */
  const pins = useRef(new Map<string, HTMLElement>());
  const active = useRef<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [problem, setProblem] = useState<"배경" | "지도" | null>(null);
  const places: Place[] = locations.map((location) => ({
    location, results: results.filter((r) => r.aptSeq === location.aptSeq),
  }));
  const placesRef = useRef(places);
  const chosen = places.filter((p) => selected.includes(p.location.aptSeq)).flatMap((p) => p.results);
  const listed = chosen.length > 0 ? chosen : preview ? [] : results;

  /** 목록에서 가리킨 단지를, 없으면 고른 단지를 지도에서 강조한다. */
  function highlight(aptSeqs: string[]) {
    active.current = aptSeqs;
    new Set(pins.current.values()).forEach((pin) => pin.classList.remove("on"));
    aptSeqs.forEach((aptSeq) => pins.current.get(aptSeq)?.classList.add("on"));
  }
  function point(target: EventTarget | null) {
    const aptSeq = target instanceof Element ? target.closest<HTMLElement>("[data-apt]")?.dataset.apt : undefined;
    highlight(aptSeq ? [aptSeq] : selected);
  }
  useEffect(() => {
    highlight(selected);
    list.current?.scrollTo(0, 0);
  }, [selected]);

  useEffect(() => {
    let map: MapLibre | undefined;
    let closed = false;
    (async () => {
      const { LngLatBounds, Marker } = await import("maplibre-gl");
      if (closed) return;
      const all = placesRef.current;
      const boundsOf = (list: Place[]) =>
        list.reduce((bounds, { location: l }) => bounds.extend([l.lng, l.lat]), new LngLatBounds());
      map = await openMap(box.current!, { bounds: boundsOf(all), fitBoundsOptions: { padding: 48, maxZoom: 15 }, maxZoom: MAX_ZOOM + 1 },
        (failed) => setProblem(failed ? "배경" : null));
      if (closed) return map.remove();
      const current = map;

      let markers: Marker[] = [];
      const draw = () => {
        const focused = markers.findIndex((m) => m.getElement() === document.activeElement);
        markers.forEach((m) => m.remove());
        pins.current.clear();
        markers = clusterByScreen(all, ({ location: l }) => current.project([l.lng, l.lat])).map(({ at, members }) => {
          const button = document.createElement("button");
          button.type = "button";
          const only = members.length === 1 ? at.results[0]! : null;
          button.className = only ? "pin" : "pin many";
          button.textContent = only ? formatShortAmount(only.deal.amountManwon) : `${members.length}곳`;
          button.setAttribute("aria-label", only ? `${only.name} ${button.textContent}` : `단지 ${members.length}곳 모여 있음`);
          button.addEventListener("click", () => {
            const bounds = boundsOf(members);
            const apart = !bounds.getSouthWest().toArray().every((v, i) => v === bounds.getNorthEast().toArray()[i]);
            if (!only && apart && current.getZoom() < MAX_ZOOM - 0.1) {
              current.fitBounds(bounds, { padding: 64, maxZoom: MAX_ZOOM });
            } else {
              setSelected(members.map((m) => m.location.aptSeq));
            }
          });
          members.forEach((m) => pins.current.set(m.location.aptSeq, button));
          return new Marker({ element: button }).setLngLat([at.location.lng, at.location.lat]).addTo(current);
        });
        highlight(active.current);
        if (focused >= 0) markers[Math.min(focused, markers.length - 1)]?.getElement().focus({ preventScroll: true });
      };
      draw();
      current.on("zoomend", draw);
      current.on("resize", draw);
    })().catch(() => !closed && setProblem("지도"));
    return () => {
      closed = true;
      map?.remove();
    };
  }, []);

  return (
    <>
      {problem && (
        <p className="notice" role="alert">
          {problem === "배경"
            ? "지도 배경을 불러오지 못했습니다. 단지 위치와 금액은 볼 수 있습니다."
            : preview ? "이 브라우저에서 지도를 열지 못했습니다." : "이 브라우저에서 지도를 열지 못했습니다. 목록으로 봐 주세요."}
        </p>
      )}
      <div className={preview ? undefined : "map-split"}>
        <div ref={box} className="map" hidden={problem === "지도"} />
        <div ref={list} className="map-list">
          <div className="section-head">
            <p className="muted" aria-live="polite">
              {chosen.length > 0
                ? `고른 단지 ${selected.length}곳`
                : `금액을 누르면 단지 정보가 나옵니다. ${LOCATION_SOURCE}`}
            </p>
            {chosen.length > 0 && <button type="button" className={preview ? "button" : "button wide-only"} onClick={() => setSelected([])}>전체 보기</button>}
          </div>
          <ul
            className={chosen.length > 0 ? "results" : "results wide-only"} aria-label={chosen.length > 0 ? "고른 단지" : "지도에 표시한 검색 결과"}
            hidden={listed.length === 0}
            onPointerOver={(e) => point(e.target)} onPointerLeave={() => point(null)}
            onFocus={(e) => point(e.target)} onBlur={() => point(null)}
          >
            {listed.map((r) => <FoundItem key={`${r.aptSeq}:${r.area}`} result={r} budget={budget} />)}
          </ul>
        </div>
      </div>
    </>
  );
}
