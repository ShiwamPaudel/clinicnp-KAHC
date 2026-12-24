-- 0044_show_switched_off_items.sql — whether Items lists the items that are
-- switched off.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-09-09: items that are switched off should not show on the Items
-- tab, and a setting decides it rather than removing them. Settings → Company
-- → "Items that are switched off".
--
--   show_inactive_items  1 = Items lists them too, marked Inactive (as before
--                        this setting); 0 = Items lists only the items that are
--                        switched on. Default 0, as the owner asked.
--
-- Additive only: no row changes.
-- @verify company, items

ALTER TABLE company ADD COLUMN show_inactive_items INTEGER NOT NULL DEFAULT 0;
