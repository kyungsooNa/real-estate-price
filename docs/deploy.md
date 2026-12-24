# 배포

웹은 Vercel, DB는 Neon, 매일 수집은 GitHub Actions에서 실행합니다.
앱은 표준 PostgreSQL과 Node.js만 쓰므로 다른 곳에 배포해도 코드는 그대로입니다.

## 1. 기본 브랜치를 `main`으로 정하기

예약 수집은 GitHub의 기본 브랜치에서만 실행됩니다. 저장소 Settings → General → Default branch에서
현재 브랜치 이름을 `main`으로 바꾸거나, `main`을 만들어 기본으로 지정합니다.

## 2. DB 만들기 (Neon)

프로젝트를 만들고 연결 문자열 두 개를 복사합니다. 리전은 한국과 가까운 곳(예: 싱가포르)을 고릅니다.
다른 리전을 고르면 `vercel.json`의 `regions`도 DB와 가까운 곳으로 바꿉니다.

| 연결 | 쓰는 곳 |
|---|---|
| **Direct** (호스트에 `-pooler` 없음) | GitHub Actions 수집 |
| **Pooled** (호스트에 `-pooler` 있음) | Vercel 웹 |

수집에 Pooled 주소를 쓰면 안 됩니다. 동시 실행을 막는 세션 잠금이 트랜잭션 단위 풀러에서는 제대로 동작하지 않습니다.

## 3. 수집 설정 (GitHub)

저장소 Settings → Secrets and variables → Actions

| 종류 | 이름 | 값 |
|---|---|---|
| Secret | `DATABASE_URL` | Neon **Direct** 주소 |
| Secret | `DATA_GO_KR_SERVICE_KEY` | 공공데이터포털 일반 인증키 |
| Variable | `COLLECT_ENABLED` | 5번까지 확인한 뒤 `true` |

## 4. 최초 적재

Actions → 실거래가 수집 → Run workflow에서 `months`에 `36`을 넣고 실행합니다. 테이블도 이때 만들어집니다.

## 5. 웹 배포 (Vercel)

저장소를 가져온 뒤 환경 변수 `DATABASE_URL`에 Neon **Pooled** 주소를 넣고 배포합니다.
웹에는 공공데이터포털 인증키가 필요 없으니 넣지 않습니다.

배포 후 `/status`에 36개월이 보이고 `/api/health`가 200인지 확인한 다음 `COLLECT_ENABLED`를 `true`로 바꿉니다.

## 운영

- **실행 시각:** 매일 04:17(최근 3개월), 매월 2일 05:37(최근 36개월), 한국 시간. GitHub 사정으로 늦어질 수 있습니다.
- **실패 알림:** 수집이 실패하면 `실거래가 수집 실패` 이슈가 열리고, 이미 열려 있으면 댓글이 달립니다. 해결한 뒤 이슈를 닫습니다.
- **수집 중단 감지:** 공개 저장소에 60일간 활동이 없으면 GitHub이 예약 실행을 끕니다. 이때는 실패 이슈도 생기지 않으므로,
  외부 모니터링 서비스가 `/api/health`를 확인하게 등록합니다. 이틀 넘게 갱신되지 않으면 503을 돌려줍니다.
- **스키마 변경:** 마이그레이션은 수집 직전에 적용됩니다. 새 테이블이나 열을 쓰는 코드는 배포 전에 수집을 수동 실행해 먼저 적용합니다.
