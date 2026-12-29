ALTER TABLE complex_locations
  ALTER COLUMN pnu DROP NOT NULL,
  ADD COLUMN source text NOT NULL DEFAULT 'parcel',
  ADD COLUMN source_ref text,
  ADD CONSTRAINT complex_locations_source_check CHECK (
    (source = 'parcel' AND pnu IS NOT NULL AND source_ref IS NULL)
    OR (source = 'seoul_openapt' AND pnu IS NULL AND source_ref IS NOT NULL)
  );
