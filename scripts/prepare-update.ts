// 켜져 있는 앱을 그대로 둔 채 새 코드를 빌드한다. 다음에 켜는 앱이 이 빌드를 쓴다.
import { buildApp } from "./app-build";

process.exitCode = buildApp({ ...process.env, ESTATE_LOCAL_SYSTEM: "1" }) ? 0 : 1;
