import type { NextConfig } from "next";

const config: NextConfig = {
  // Run.bat으로 켤 때는 같은 폴더에서 작업 중인 다른 파일의 타입 오류 때문에 앱을 못 쓰게 되지 않도록 한다. 타입 검사는 CI가 한다.
  typescript: { ignoreBuildErrors: process.env.ESTATE_LOCAL_BUILD === "1" },
};

export default config;
