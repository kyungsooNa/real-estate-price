// MapLibre의 worker는 번들러가 옮겨주지 않는다. 설치된 버전의 파일을 그대로 public에 복사해 제공한다.
import { copyFileSync, mkdirSync } from "node:fs";

const from = new URL("../node_modules/maplibre-gl/dist/", import.meta.url);
const to = new URL("../public/maplibre/", import.meta.url);
mkdirSync(to, { recursive: true });
for (const name of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) copyFileSync(new URL(name, from), new URL(name, to));
