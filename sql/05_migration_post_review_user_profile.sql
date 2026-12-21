-- For an existing database selected explicitly by the operator.
-- Run the preflight in docs/POST_REVIEW_ENHANCEMENTS.md before applying.
ALTER TABLE users
  ADD COLUMN date_of_birth DATE NULL DEFAULT NULL,
  ADD COLUMN place_of_birth VARCHAR(200) NULL DEFAULT NULL;
