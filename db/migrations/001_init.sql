CREATE TABLE complexes (
  apt_seq        text PRIMARY KEY,          -- API 단지 일련번호
  sgg_cd         char(5) NOT NULL,
  umd_nm         text NOT NULL,             -- 법정동
  jibun          text,
  road_address   text,
  name           text NOT NULL,
  build_year     integer,
  latest_deal_ym char(6) NOT NULL           -- 이 단지 정보의 출처가 된 가장 최근 계약월
);
CREATE INDEX complexes_sgg_idx ON complexes (sgg_cd);

-- 수집 단위(구 × 계약월). 행이 있으면 해당 월은 한 번 이상 전체 수집에 성공한 것이다.
CREATE TABLE collected_months (
  sgg_cd          char(5) NOT NULL,
  deal_ym         char(6) NOT NULL,
  trade_count     integer NOT NULL,
  cancelled_count integer NOT NULL,
  collected_at    timestamptz NOT NULL,
  PRIMARY KEY (sgg_cd, deal_ym)
);

-- 계약일·면적·층·금액이 모두 같은 별개 거래가 있을 수 있어 자연 키 UNIQUE를 두지 않는다.
-- id는 월을 다시 수집할 때마다 바뀌므로 외부에서 영구 식별자로 쓰면 안 된다.
CREATE TABLE trades (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sgg_cd         char(5) NOT NULL,
  deal_ym        char(6) NOT NULL,
  apt_seq        text NOT NULL REFERENCES complexes (apt_seq),
  deal_date      date NOT NULL,
  area_m2        numeric(10, 4) NOT NULL CHECK (area_m2 > 0),
  amount_manwon  integer NOT NULL CHECK (amount_manwon > 0),
  floor          integer,
  apt_dong       text,
  dealing_type   text,
  is_cancelled   boolean NOT NULL,
  cancelled_on   date,
  registered_on  date,
  raw            jsonb NOT NULL,
  FOREIGN KEY (sgg_cd, deal_ym) REFERENCES collected_months (sgg_cd, deal_ym)
);
CREATE INDEX trades_month_idx ON trades (sgg_cd, deal_ym);
CREATE INDEX trades_complex_idx ON trades (apt_seq, area_m2, deal_date DESC);

-- 가격 집계는 반드시 이 뷰를 쓴다. 거래 내역 화면은 trades를 써서 해제 건도 표시한다.
CREATE VIEW active_trades AS SELECT * FROM trades WHERE NOT is_cancelled;

CREATE TABLE collection_runs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sgg_cd         char(5) NOT NULL,
  deal_ym        char(6) NOT NULL,
  status         text NOT NULL CHECK (status IN ('success', 'failed')),
  previous_count integer,
  trade_count    integer,
  error          text,
  started_at     timestamptz NOT NULL,
  finished_at    timestamptz NOT NULL DEFAULT now()
);
