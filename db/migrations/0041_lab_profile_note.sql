-- 0041_lab_profile_note.sql — a profile's own note on the report.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-17: like a test's "Note on the report" (lab_tests.description),
-- a profile can carry one, printed once right after the profile's table on the
-- report, before its tests' notes. Typed by the lab; nothing is seeded
-- (Rules §2.2). Empty prints nothing.

ALTER TABLE lab_test_groups ADD COLUMN description TEXT NOT NULL DEFAULT '';
