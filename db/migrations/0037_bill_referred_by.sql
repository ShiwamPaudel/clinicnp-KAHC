-- 0037_bill_referred_by.sql — the doctor who referred the patient, on the bill.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-14: tests are referred by a doctor. At the counter the bill
-- names the referring doctor, picked from Settings → Doctors (from the list
-- only, never typed). It prints under Date / Time as "Ref. By", and on the lab
-- report's "Referred by". No doctor chosen prints "Self".
--
--   referred_by_doctor_id  the doctor picked; NULL = Self
--   referred_by            the doctor's name as it was when the bill was made,
--                          so renaming a doctor never changes a past bill
--                          (the snapshot rule, Rules §2.9); '' = Self
--
-- Additive only: every existing bill reads as Self.
-- @verify bills

ALTER TABLE bills ADD COLUMN referred_by_doctor_id TEXT REFERENCES doctors(id);
ALTER TABLE bills ADD COLUMN referred_by TEXT NOT NULL DEFAULT '';
