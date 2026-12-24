# 아파트 실거래가

국토교통부 아파트 매매 실거래가를 모아 단지별 거래 내역과 가격 추이를 보여주는 웹앱입니다.
현재는 1단계로, 서울 강남구(11680) 데이터 수집과 수집 현황 화면까지 있습니다.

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
- 실행 결과는 `collection_runs`에 남고, 실패한 월이 있으면 종료 코드가 1입니다.

## 테스트

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/real_estate npm test
npm run typecheck
```

테스트 데이터는 가상으로 만든 것이며, 임시 스키마에서 실행한 뒤 지웁니다.
