ALTER TABLE complex_locations
  DROP CONSTRAINT complex_locations_source_check,
  ADD CONSTRAINT complex_locations_source_check CHECK (
    (source = 'parcel' AND pnu IS NOT NULL AND source_ref IS NULL)
    OR (source IN ('seoul_openapt', 'verified_location') AND pnu IS NULL AND source_ref IS NOT NULL)
  );
