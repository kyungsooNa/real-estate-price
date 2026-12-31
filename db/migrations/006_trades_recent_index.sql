-- 최근 기간을 보는 화면(홈, 조건 검색, 시세 동향)이 원본(raw)까지 든 전체 표를 읽지 않게 한다.
-- 화면에 필요한 열을 함께 담아 색인만 읽고 끝낸다.
CREATE INDEX trades_active_date_idx ON trades (deal_date)
  INCLUDE (sgg_cd, deal_ym, apt_seq, area_m2, amount_manwon, floor, id)
  WHERE NOT is_cancelled;
