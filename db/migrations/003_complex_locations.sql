-- 연속지적도에서 찾은 단지 위치. 필지 안의 한 점이며 단지 중심이나 출입구가 아니다.
CREATE TABLE complex_locations (
  apt_seq    text PRIMARY KEY REFERENCES complexes (apt_seq),
  pnu        char(19) NOT NULL,
  lng        double precision NOT NULL,
  lat        double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
