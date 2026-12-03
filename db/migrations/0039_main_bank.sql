-- 0039_main_bank.sql — the clinic's main bank account.
--
-- Append-only: never edit once applied.
--
-- Owner, 2083-08-17 (asked at the NOA install, the same code base): money
-- taken by QR / wallet lands in the clinic's bank, and a bank payment made
-- without choosing a bank comes out of it. When set, the books read
-- 'QR / wallet collections' (sys:qr) and 'Bank (account not chosen)'
-- (sys:bank_unassigned) as this account, for every day, past and future
-- (lib/repos/ledger.ts). NULL keeps them as they were.
-- Chosen under Accounts → Account heads; nothing is seeded.

ALTER TABLE company ADD COLUMN main_bank_account_id TEXT;
