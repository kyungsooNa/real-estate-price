# 아파트 실거래가

국토교통부 아파트 매매 실거래가를 모아 단지별 거래 내역과 가격 추이를 보여주는 웹앱입니다.
시군구별로 수집하며(기본값은 강남구 11680, 서울·경기 코드는 `src/regions.ts`), 단지 검색(`/`), 단지 상세(`/complexes/{aptSeq}`), 조건 검색(`/find`), 단지 비교(`/compare`), 관심 단지(`/watch`), 수집 현황(`/status`) 화면이 있습니다.

## 시작하기

Node.js 22.12 이상과 PostgreSQL 16이 필요합니다.

```bash
cp .env.example .env        # DATA_GO_KR_SERVICE_KEY 입력
docker compose up -d
npm ci
npm run db:migrate
npm run dev
```

인증키는 [공공데이터포털](https://www.data.go.kr/data/15126468/openapi.do)에서 활용신청 후 발급받습니다.

윈도우에서는 `.env`를 채운 뒤 `Run.bat`을 더블클릭하면 메뉴에서 검증, 수집, 웹 실행을 고를 수 있습니다.

## 수집

```bash
npm run collect -- --month 202401 --dry-run   # DB에 쓰지 않고 응답만 검증
npm run collect -- --months 36                # 최초 적재, 이후 월 1회
npm run collect                               # 최근 3개월, 매일
```

- `구 × 계약월`의 모든 페이지를 받아 건수를 확인한 뒤 트랜잭션 하나로 교체합니다. 실패하면 기존 데이터가 남습니다.
- 내용이 완전히 같은 거래도 별개로 저장합니다. `trades.id`는 재수집 때 바뀌므로 영구 식별자로 쓰지 않습니다.
- 가격 집계에는 해제 건이 빠진 `active_trades` 뷰를, 거래 내역에는 `trades`를 씁니다.
- 기존 거래가 있는 월에 0건이 응답되면 장애로 보고 교체하지 않습니다. 실제 0건이면 `--allow-empty`를 씁니다.
- 다시 수집할 때 이전과 달라진 거래(새 거래·해제·사라짐)는 `trade_events`에 기록합니다. 최초 적재는 기록하지 않습니다.
- 실행 결과는 `collection_runs`에 남고, 실패한 월이 있으면 종료 코드가 1입니다.

`npm run areas`는 저장된 거래로 면적 묶음 규칙을 점검합니다. DB를 바꾸지 않습니다.

## 지도 좌표

단지 위치는 연속지적도에서 필지고유번호(PNU)로 찾아 `complex_locations`에 저장합니다. 파일의 이용 조건을 확인한 뒤 압축을 `data` 폴더에 풉니다.

```bash
npm run parcels -- --dry-run   # 연결률만 점검
npm run db:migrate && npm run parcels   # 저장
```

.shp, .dbf, .prj가 모두 필요합니다. 좌표계를 확신할 수 없으면 변환하지 않고 멈춥니다.

## 조회 API

| 경로 | 내용 |
|---|---|
| `GET /api/complexes?q=대치동 은마&limit=20` | 단지 검색. 단어마다 단지명·법정동·주소에서 찾습니다. |
| `GET /api/complexes/{aptSeq}` | 단지 정보와 면적 묶음별 거래 수, 최근 실거래 |
| `GET /api/complexes/{aptSeq}/trades?area=84&page=1&limit=50` | 거래 내역. 해제 건은 `isCancelled`로 표시합니다. |
| `GET /api/complexes/{aptSeq}/trend?area=84&months=36` | 개별 거래점과 최근 12개월 중위값·표본 수. 해제 건은 뺍니다. |

- 금액 단위는 만원, 면적은 전용면적(㎡)입니다. `area`는 소수점을 버린 면적 묶음이라 `84`와 `84.97`이 같은 결과를 줍니다(`src/area.ts`).
- "최근 N개월"은 이번 달을 포함한 N개 계약월입니다.
- `missingMonths`가 비어 있지 않으면 아직 수집하지 않은 달이 있어 추이와 중위값이 불완전합니다.

## 화면 구성

화면별 역할, 표시 원칙, 다음 UI 작업은 [docs/ui.md](docs/ui.md)에 있습니다.

## 배포

[docs/deploy.md](docs/deploy.md)를 참고하세요.

## 테스트

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/real_estate npm test
npm run typecheck
```

테스트 데이터는 가상으로 만든 것이며, 임시 스키마에서 실행한 뒤 지웁니다.
