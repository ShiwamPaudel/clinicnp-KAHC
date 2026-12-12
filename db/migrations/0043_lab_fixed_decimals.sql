-- 0043_lab_fixed_decimals.sql — a result that always shows its decimals.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-26: with Decimals 1, LDL/HDL Ratio worked out as 2 prints
-- "2.0", and Triglyceride typed as 2 is saved and printed "2.0". Only for the
-- tests the lab ticks in Lab → Tests ("Always show the decimals", beside
-- Decimals); every other test keeps D-247 (0.80 prints 0.8, typed values as
-- typed). 1 = add zeros up to the decimals, typed or worked out; a value typed
-- with more decimals is never cut.
--
-- @verify lab_tests, lab_test_parameters

ALTER TABLE lab_tests ADD COLUMN fixed_decimals INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lab_test_parameters ADD COLUMN fixed_decimals INTEGER NOT NULL DEFAULT 0;
