# 아파트 실거래가

국토교통부 아파트 매매 실거래가를 모아 단지별 거래 내역과 가격 추이를 보여주는 웹앱입니다.
서울 25개 구와 경기 47개 시·군·구를 지원하며(지역 코드는 `src/regions.ts`), 단지 검색(`/`), 단지 상세(`/complexes/{aptSeq}`), 조건 검색(`/find`), 단지 비교(`/compare`), 관심 단지(`/watch`), 수집 현황(`/status`) 화면이 있습니다.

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

윈도우에서는 `.env`를 채운 뒤 `Run.bat`을 더블클릭하면 기본 브라우저에서 앱이 열립니다. 실데이터 검증이나 수집 메뉴는 `Run.bat menu`로 엽니다.
처음 켤 때와 코드가 바뀌었을 때는 앱을 빌드하느라 1분 정도 더 걸립니다. 코드를 고치면서 바로 확인하려면 `npm run dev`를 씁니다.
로컬 포트 55487을 쓰는 경우 `Run.bat`은 `%LOCALAPPDATA%\real-estate-price\gangnam-pg16`에 설치된 PostgreSQL도 시작합니다. 같은 구조의 별도 설치를 쓰면 `ESTATE_LOCAL_DB_ROOT`에 기존 `data`와 `runtime\bin`이 들어 있는 폴더를 지정할 수 있습니다.

앱의 **시스템 관리** 메뉴(`http://127.0.0.1:3000/system`)에서 앱을 다시 켜고 실거래가를 수집합니다. `Run.bat`으로 켰을 때만 있는 화면입니다. `System.bat`을 실행하면 이 화면이 열리고, 앱이 꺼져 있으면 같은 기능의 화면(`http://127.0.0.1:3001/`)이 열립니다. **최신 코드 받아 재실행**은 원격 `main`의 변경을 받아, 앱을 켜 둔 채 새로 빌드하고 마지막에만 잠깐 껐다 켭니다. 빌드하지 못하면 쓰던 앱을 그대로 둡니다. 설치 패키지가 바뀐 업데이트는 앱을 먼저 끄고 진행합니다. Git이 충돌 없이 갱신할 수 없으면 화면에 사유를 표시합니다. 이때 관리 화면도 새 버전으로 바뀝니다. 수집 중이면 다음에 앱을 켤 때 바뀝니다. **앱 종료**를 눌러도 관리 화면에서 다시 실행할 수 있습니다.

**최근 3개월 수집**은 서울 전체와 한 번이라도 수집한 다른 지역의 실거래가를 수집한 뒤 `data`에 있는 연속지적도로 지도 좌표를 갱신합니다. 계약 몇 달 뒤에 해제되거나 정정되는 거래가 있어, 최근 36개월 중 나머지 달도 빠진 달, 오래 갱신하지 않은 달 순으로 한 번에 100건(지역×달)씩 받습니다. 작업 기록에서 구별 수집 결과, 유효 거래가 있는 단지의 지도 좌표 연결률, 좌표 미연결 단지 수를 확인할 수 있습니다.
**경기 36개월 수집 (처음 한 번)**을 마치면 경기도 이후 **최근 3개월 수집**과 매일 자동 수집에 함께 들어갑니다. 중간에 끊기면 다시 누르거나 그대로 두어도 됩니다. 경기를 한 곳이라도 수집했으면 47개 지역 모두를 수집 대상으로 보고, 빠진 지역과 달을 수집 현황(`/status`)에 표시하며 이후 수집 때마다 나누어 채웁니다. 경기 단지의 지도 좌표를 연결하려면 경기도 연속지적도도 `data`에 풀어야 합니다.
자동 시작 설정이 된 로컬 PostgreSQL이 꺼져 있으면 수집 전에 켭니다.
마지막 수집의 결과와 종료 시각은 관리 서버를 다시 시작한 뒤에도 표시됩니다.

### 윈도우 매일 수집

`powershell.exe -NoProfile -File scripts/register-daily-collection.ps1`을 실행하면 작업 스케줄러의 `ApartmentPrice-DailySeoul`에 매일 오전 4시 17분(윈도우 현지 시각) 수집이 등록됩니다. 다른 시각을 쓰려면 등록할 때 `-At 07:30:00`처럼 지정합니다.

윈도우에 로그인한 상태에서 실행되며 웹앱은 꺼져 있어도 됩니다. 설정된 로컬 PostgreSQL을 켠 뒤 서울과 이미 수집한 지역의 최근 3개월 실거래와 지도 좌표를 갱신합니다. 마지막 실행 기록은 `%LOCALAPPDATA%\ApartmentPrice\daily-collection.log`에 남습니다.
시스템 관리 화면에서 다음 자동 수집 시각과 마지막 실행 결과를 확인할 수 있습니다.

## 수집

```bash
npm run collect -- --month 202401 --dry-run   # DB에 쓰지 않고 응답만 검증
npm run collect -- --seoul --months 36       # 서울 25개 구 최초 적재, 이후 월 1회
npm run collect -- --seoul                   # 서울 25개 구 최근 3개월, 매일
npm run collect -- --gyeonggi --months 36    # 경기 47개 시·군·구 최초 적재
npm run collect -- --collected               # 서울과 이미 수집한 다른 지역의 최근 3개월
npm run collect -- --collected --older 100   # 위에 더해, 빠졌거나 오래 갱신하지 않은 지난 달도 100건까지
npm run collect -- --sgg 11680 --months 3    # 강남구만 갱신
```

지역 옵션을 생략하면 강남구(11680)를 수집합니다.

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
npm run parcels -- --incremental   # 좌표가 없거나 지번 코드가 바뀐 단지만 갱신
npm run parcels -- --incremental --address-db data/address-db/seoul.txt   # 도로명주소로 지번 보완
```

.shp, .dbf, .prj가 모두 필요합니다. 좌표계를 확신할 수 없으면 변환하지 않고 멈춥니다.
윈도우 메뉴의 2번과 3번은 실거래 수집 뒤 `data`의 연속지적도로 지도 좌표를 갱신합니다. 지적도가 없으면 좌표 갱신만 건너뜁니다.

`--address-db`에는 [우정사업본부 지역별 주소 DB](https://www.epost.go.kr/search/zipcode/areacdAddressDown.jsp)의 서울특별시 TXT 파일 경로를 넣습니다. 신고 지번으로 필지를 찾기 어려우면 자치구·법정동·도로명주소가 모두 일치하고 지번이 하나로 확인되는 항목을 연속지적도와 대조합니다.

지적도 대조 뒤에도 좌표가 없으면 [서울시 공동주택 아파트 정보 (OA-15818)](https://data.seoul.go.kr/dataList/OA-15818/S/1/datasetView.do)의 JSON을 사용할 수 있습니다. 자치구·법정동·도로명주소·단지명이 일치하는 좌표만 저장하며, 기존 좌표가 있는 단지는 건드리지 않습니다.

```bash
npm run db:migrate
npm run openapt:locations -- --file data/seoul-openapt/OA-15818.json --dry-run
npm run openapt:locations -- --file data/seoul-openapt/OA-15818.json
```

다른 공개 자료와 대조해 개별 확인한 대표점은 `npm run parcels -- --verified-only`로 연결합니다. 연결 대상은 단지 일련번호·이름·주소가 모두 일치하고 아직 좌표가 없는 단지입니다. `--dry-run`으로 저장 대상을 확인할 수 있습니다.

- 용산동아파트는 주소정보누리집에서 확인한 녹사평대로 250-1에 대응하는 건물 도형 안의 한 점을 사용합니다. [OpenStreetMap 기여자, ODbL](https://www.openstreetmap.org/copyright) · [건물 도형](https://www.openstreetmap.org/way/822891090)
- 은평뉴타운 폭포동 4단지 426~428동은 연서로44길 55의 428동 앞 놀이터(시설번호 32115)를 대표점으로 사용합니다. [행정안전부 어린이놀이시설 안전관리시스템](https://www.cpf.go.kr/)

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
