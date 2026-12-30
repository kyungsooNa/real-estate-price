import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibre, MapOptions } from "maplibre-gl";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const LOCATION_SOURCE = "표시 위치는 단지 입구와 다를 수 있습니다. 위치 자료: 연속지적도, 서울시 공동주택 아파트 정보";

/** 한글 안내와 배경을 갖춘 지도를 연다. 배경을 받지 못하면 onBackground(true)를 부르고, 표지는 그대로 쓸 수 있다. */
export async function openMap(
  container: HTMLElement,
  options: Omit<MapOptions, "container" | "style">,
  onBackground: (failed: boolean) => void,
): Promise<MapLibre> {
  const { Map: MapView, NavigationControl, getVersion, setWorkerUrl } = await import("maplibre-gl");
  // scripts/copy-map-worker.mjs가 복사해 둔 파일. 버전을 붙여 이전 캐시와 섞이지 않게 한다.
  setWorkerUrl(new URL(`/maplibre/maplibre-gl-worker.mjs?v=${getVersion()}`, location.href).href);
  const map = new MapView({
    ...options, container, style: STYLE_URL, dragRotate: false, pitchWithRotate: false,
    cooperativeGestures: matchMedia("(pointer: coarse)").matches,
    locale: {
      "NavigationControl.ZoomIn": "확대", "NavigationControl.ZoomOut": "축소", "Map.Title": "지도",
      "AttributionControl.ToggleAttribution": "지도 출처",
      "CooperativeGesturesHandler.WindowsHelpText": "Ctrl을 누른 채 스크롤하면 확대됩니다",
      "CooperativeGesturesHandler.MacHelpText": "⌘를 누른 채 스크롤하면 확대됩니다",
      "CooperativeGesturesHandler.MobileHelpText": "두 손가락으로 지도를 움직이세요",
    },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }));
  map.on("error", () => !map.isStyleLoaded() && onBackground(true));
  map.on("style.load", () => {
    onBackground(false);
    // 배경 글자는 한글 이름을 먼저 쓴다.
    for (const layer of map.getStyle().layers) {
      if (layer.type === "symbol" && JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name")) {
        map.setLayoutProperty(layer.id, "text-field", ["coalesce", ["get", "name:ko"], ["get", "name"]]);
      }
    }
  });
  return map;
}
