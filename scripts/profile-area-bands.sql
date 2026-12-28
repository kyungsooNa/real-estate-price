-- 강남구, 이번 계약월 포함 최근 36개월. 해제 거래는 제외한다.
WITH period AS (
  SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AS this_month
), bands AS (
  SELECT t.apt_seq, floor(t.area_m2)::int AS band,
         count(*)::int AS trades, count(DISTINCT t.area_m2)::int AS sizes,
         min(t.area_m2) AS min_area, max(t.area_m2) AS max_area
  FROM active_trades t CROSS JOIN period
  WHERE t.sgg_cd = '11680'
    AND t.deal_ym BETWEEN to_char(this_month - interval '35 months', 'YYYYMM')
                      AND to_char(this_month, 'YYYYMM')
  GROUP BY t.apt_seq, floor(t.area_m2)
), neighbors AS (
  SELECT bands.*, lag(max_area) OVER (PARTITION BY apt_seq ORDER BY band) AS previous_max
  FROM bands
)
SELECT apt_seq, c.name, c.umd_nm, band, trades, sizes, min_area, max_area,
       max_area - min_area AS spread, previous_max,
       CASE WHEN floor(previous_max) = band - 1 THEN min_area - previous_max END AS boundary_gap
FROM neighbors JOIN complexes c USING (apt_seq)
ORDER BY apt_seq, band;
