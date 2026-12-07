-- 0042_lab_bold_choices.sql — which answers of a pick list print bold.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-21 (Urine RE / Stool RE): "Seen", "Few Seen", "+", "++" and
-- the like print bold on the report. The lab ticks them per test or value in
-- Lab → Tests, beside the default result. A JSON list of the choices; '[]'
-- for none. Ticking "Others" makes whatever is typed under it bold.

ALTER TABLE lab_tests ADD COLUMN bold_options TEXT NOT NULL DEFAULT '[]';
ALTER TABLE lab_test_parameters ADD COLUMN bold_options TEXT NOT NULL DEFAULT '[]';
