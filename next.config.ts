import type { NextConfig } from "next";

/** Run.bat으로 켤 때의 빌드 (scripts/app-build.ts) */
const local = process.env.ESTATE_LOCAL_BUILD === "1";

const config: NextConfig = {
  // 켜져 있는 앱과 겹치지 않는 폴더에 빌드한다.
  distDir: process.env.ESTATE_DIST_DIR || ".next",
  typescript: {
    // 같은 폴더에서 작업 중인 다른 파일의 타입 오류 때문에 앱을 못 쓰게 되지 않도록 한다. 타입 검사는 CI가 한다.
    ignoreBuildErrors: local,
    // Next.js가 빌드 폴더를 tsconfig.json에 적어 넣으면 다음 업데이트에서 코드를 받지 못할 수 있다.
    tsconfigPath: local ? "tsconfig.local-build.json" : "tsconfig.json",
  },
};

export default config;
