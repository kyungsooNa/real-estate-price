-- 재수집 때 발견한 변경 기록. id는 계속 증가하고 바뀌지 않으므로 "어디까지 확인했는지"의 기준으로 쓴다.
-- 수집은 한 번에 하나만 실행되므로, 나중에 보이는 기록의 id가 이미 본 id보다 작은 경우는 없다.
CREATE TABLE trade_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  apt_seq        text NOT NULL REFERENCES complexes (apt_seq),
  area_m2        numeric(10, 4) NOT NULL,
  type           text NOT NULL CHECK (type IN ('new', 'cancelled', 'removed')),
  deal_date      date NOT NULL,
  amount_manwon  integer NOT NULL,
  floor          integer,
  detected_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_events_complex_idx ON trade_events (apt_seq, area_m2, id DESC);
