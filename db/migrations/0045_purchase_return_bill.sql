-- A purchase return belongs to the bill its goods came on, so it comes off
-- that bill's payable (owner, 2083-09-11). NULL on returns made before this
-- and on supplier returns made from Stock out, which name no bill.
--
-- total_paisa stays what comes off the supplier's balance: the amount the
-- supplier credits, which their credit note may round (3,232.80 -> 3,233.00).
-- The lines' cost_paisa stays what leaves the stock; the books put any
-- difference between the two on Rounding.
ALTER TABLE purchase_returns ADD COLUMN purchase_id TEXT REFERENCES purchases(id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_purchase ON purchase_returns(purchase_id);
