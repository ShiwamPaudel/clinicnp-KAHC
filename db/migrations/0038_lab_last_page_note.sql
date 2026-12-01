-- 0038_lab_last_page_note.sql — text printed under the signatures on the
-- last page of a lab report only.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-15 (Settings → Lab report): a disclaimer under the signature
-- line of the last page. The other two notes (0034) stay as they are:
--   page_note       under the signatures on every page
--   end_note        once, after the last result (above the signatures)
--   last_page_note  under the signatures, on the last page only (this)
-- Typed by the lab; nothing is seeded (Rules §2.2). Empty prints nothing and
-- leaves the report exactly as it was.

ALTER TABLE lab_settings ADD COLUMN last_page_note TEXT NOT NULL DEFAULT '';
