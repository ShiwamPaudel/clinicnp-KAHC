-- 0040_lab_signatures_last_page.sql — where the report's signatures print.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-17 (Settings → Lab report): the signatures print at the foot
-- of every page, as they always have (0), or on the last page only (1), at
-- its bottom with the last-page note (report-last-page.tsx).

ALTER TABLE lab_settings ADD COLUMN signatures_last_page_only INTEGER NOT NULL DEFAULT 0;
