# Lab.md — the Laboratory module

The in-house laboratory, built for Koshi Aarogya Healthcare (owner's scope,
2083-08-03). It is the third module beside Pharmacy and Clinic: switched on per
install (`company.module_lab`, 0023), enforced on the server with
`requireModule('lab')`, hidden — never deleted — when switched off.

The flow is the one the owner asked for (2083-08-04): **Billing → Sample
collection → Result entry → Approval → Reports. That's it.** In Result entry
each test is either done here or **sent to another laboratory**, test by test
(one bill can have both); a sent test goes straight to Reports. There is no
Dispatch step and no "report received / given to patient" tracking. The pages
are a ClinicNP-style port of an earlier laboratory product's tabs; that
product's name appears nowhere in ClinicNP (owner's instruction).

## Owner's decisions (2083-08-03)

| | Decision |
|---|---|
| Report delivery | **A QR code on the bill**, printed only when the bill carries a lab test. No SMS, no email. |
| The link | **Short** (`/r/<10 characters>`), opens the report **directly** — no phone check. Unguessable, and every view is logged. |
| Dues | The QR link shows nothing until the bill is **fully paid**. Staff can still print inside ClinicNP. |
| Referring doctor | **Picked on the bill** from Settings → Doctors (never typed; 0037, owner 2083-08-14): printed as "Ref. By" under Date / Time on the bill and as "Referred by" on the report (copied to the order, still correctable on the order page); nobody picked prints **Self**. No commission. *(Was: a typed name, taken from the patient's form.)* |
| Reference ranges | Entered by KAHC's **lab in-charge**. Never seeded, guessed or copied in (Rules §2.2). |
| Sent-out tests | KAHC does **both**: its own laboratory, and some samples sent out (owner, 2083-08-03). **From Result entry, per test** (2083-08-04, 0027) — the counter-side send-out (`services.outsourced`, a partner picked at billing, `/sendout`) is retired; its old rows stay readable in statements and the books. |
| What a laboratory charges | **Each outside laboratory has its own price list** (Settings → Outside labs → the lab). A test sent there appears on it by itself; the owner fills in the price (2083-08-04). |
| Catalogue | **NOA's catalogue, exactly, since 2083-08-18 (D-249)**: imported from NOA's export with `pnpm db:import-lab-catalogue` (133 tests, 15 profiles and packages; letterhead, outside labs and non-lab services stay KAHC's). Before that: **emptied on 2083-08-09 (D-218)**; the owner adds tests, profiles and packages one by one. Same day, from the owner's report photos (D-219): 53 tests, 10 profiles and the Whole Body Checkup package (wbc, Rs 4000), tests and profiles at Rs 0 until priced. 2083-08-11 (D-229), from the owner's report files: 17 more tests (76), the Apolipoprotein A1 & B, Serum and Iron Profile profiles, VDRL in Serology Test. Before that: copied from the bgp install with **no rates and no ranges** (2083-08-04): 258 lab tests, 17 profiles; its 91 non-lab items became Clinic services. Histopathology became a lab department so its tests can be sent out. |
| Rates | **Aster Path Labs' MRP list** (2083-08-05, `import-templates/aster-price-list.xlsx`): 222 tests and profiles priced, 672 tests added (930 in all; departments Molecular & Genetics and Health Packages added). `import-templates/aster-price-match.csv` records every match and gap. Reference ranges are still the lab's to enter. |

## How a bill becomes a lab order

1. Lab tests and profiles are set up under **Lab → Tests / Profiles**. Each one
   owns a row in `services` (`lab_tests.service_id`, `lab_test_groups.service_id`),
   so the counter bills it exactly like any other service. Its price lives on
   the service; the lab catalogue never stores money.
2. At the counter a bill with a lab service carries a **report token** minted
   by the counter (`labReportToken`, 10 characters from an unambiguous
   alphabet), so the QR prints immediately, even offline.
3. `ingestBill` (same transaction, idempotent on the bill id) opens one
   `lab_orders` row for the bill, expands profiles into `lab_order_tests`, opens
   one `lab_samples` row per sample type, and one pending `lab_results` row per
   test. The counter's token is kept if well-formed and unused; otherwise the
   server mints one and the reprint shows it.
   A **package** (`lab_test_groups.kind = 'package'`, 0029) holds profiles
   (`lab_test_group_profiles`) and single tests; billed, it opens every test in
   it once — a profile's tests under the profile's name, its single tests on
   their own — and a test both in a profile and on its own is done once.
   Its profiles and single tests share one `sort_order` sequence, arranged
   with ↑ / ↓ under "Order on the bill" in Lab → Packages (D-233); the bill
   (counter and reprint) lists them in that order. Packages saved before keep
   profiles then tests until someone reorders them.
4. Cancelling the bill cancels the order. (A sale return of a lab line used to
   cancel its tests; sales returns are no longer made, D-251.) A test already
   **sent to another laboratory** stays sent: the sample has gone, and that
   laboratory's charge is still owed.

## Sent to another laboratory (0027)

- Result entry lists a test only once its sample is collected (or it needs
  none). Each test there has **Send to another lab**; the toolbar's **Send
  tests to another lab** sends several at once. The person picks the
  laboratory.
- Sending sets the result to `sent_out` and writes a `lab_sendouts` row. The
  test leaves Result entry, skips Approval, and shows on Reports as
  "Vitamin D → City Lab". It is not printed on KAHC's report and the patient's
  QR page does not list it as still running.
- **Bring back** (on Result entry or the order page) undoes it, with a reason:
  the row keeps `cancelled_at`, the test returns to Result entry.
- **Price list** (`lab_partner_prices`): the first time a test is sent to a
  laboratory a row appears with no price. Setting the price charges every test
  already sent there without one — **dated the day the price is set**, so a
  closed fiscal year never changes. Later price changes apply to later sends.
- **Money**: `SENDOUT_MOVES_SQL` (lab-sendouts.ts) is the one reading of what a
  send-out owes — the charge on its charged date, and for an undone, charged
  send-out the reversal on the undo date. The partner's statement, balance,
  Payables and the ledger (Dr Outside laboratory charges, Cr the laboratory)
  all read it. The patient's bill is income from the lab as before.

## Calculated and default results (0035, D-220)

- **Formula** (numeric tests and values only): `{short code}` of another test,
  `{Value}` of the same test, `{code.Value}`; numbers, + - * / ( ). Checked
  on save. **Decimals**: rounding of the worked-out value, 2 when empty.
- Result entry fills a calculated box as its inputs are typed, marked
  "Calculated"; typing over it keeps the typed value, emptying it hands it back
  to the formula. What is on screen is what is saved.
- **Bold on the report** (0042, D-253): each pick list's answers that print bold
  (`bold_options`, `lib/lab-bold.ts`); ticking Others covers anything typed.
  Read when the report is drawn, so old reports follow.
- **Default result**: in the box when entry starts (never saved before).
- A worked-out value has no zeros at the end of its decimals (D-247): 0.80
  prints 0.8, 3.00 prints 3; 0.08 stays. Values saved before as "0.80" show
  "0.8" on the report and in Approval. A typed value is never touched.
- **Always show the decimals** (0043, D-258): a tick under Formula / Decimals
  on a number test or a number value (`fixed_decimals`). Ticked, zeros are
  added up to the Decimals (empty = 2), worked out or typed: "2" is "2.0" with
  Decimals 1, as soon as the box is left, when saved and printed
  (`keptValue`, `padDecimals`). Never cuts ("2.25" stays) and leaves "<0.1"
  and words alone. Values saved before the tick show their zeros in Result
  entry, Approval and reprints (`shownCalculated`). Unticked is D-247 above.
  A save that sends no tick keeps it.
- A choice "Other" or "Others" opens a text box for any other answer.

## Notes (D-222)

A test's Note on the report (up to 2,000 characters) prints with the line breaks it was typed with (D-229).

One optional note per report box (a profile, or a department's tests billed on
their own), typed after the box's last test in Result entry and printed after
its last row. Stored on one test of the box (`technician_remarks`), so it is
approved and locked with that test.

## Workflow states

```
sample   waiting -> collected | rejected | recollection (-> waiting)
result   pending -> draft -> submitted -> approved
            |            \-> correction_required (sent back / reopened)
            \-> sent_out (-> pending when brought back)
order    sample_pending -> result_pending -> awaiting_approval
         -> approved (something to print) | sent_out (everything sent)
         (or cancelled)

"dispatched" is a hand-over stamp from before 0027; it reads as approved.
```

Reference ranges and flags are **snapshotted onto each value** when it is
entered, so a report always shows the range in force when it was validated.
Every submit and every change after approval writes a `lab_result_versions`
snapshot; approve / send back writes `lab_result_approvals`.

## The printed report (D-202)

`components/lab/report-sheet.tsx` draws the report for printing, for the
paged preview and for the patient's `/r/` page.

- A low, high or critical value and its `L` / `H` / `LL` / `HH` are weight
  800; normal values are 400. Weight, not colour, so it shows in black and
  white.
- A test's **Note on the report** (`lab_tests.description`) prints right
  **after the box of its profile has closed**, outside the border, starting
  with the test's name (D-243): TSH's note follows the closed Thyroid
  Function Test table, whether the profile was billed on its own or in a
  package. A test billed in a package without a profile does the same after
  its box. A test billed on its own keeps its note right under it, inside
  its box. *(Until 2083-08-17 a package's notes were gathered under
  **Notes** at the end of the report; that block is gone.)* Method and the
  result's remarks stay under the test; the approver's interpretation prints
  in the Comments box.
- A **profile's Note on the report** (Lab → Profiles, 0041,
  `lab_test_groups.description`, D-246) prints once, named, right after the
  profile's closed table, before its tests' notes. Read from the catalogue
  when a report is drawn, so existing reports show it too.
- Line height 1.3 and tight padding, so more tests fit on a page; the font
  sizes are unchanged. The header row's underline is 25% ink.
- **Header (D-207, D-213, D-242):** left Name, Age / Gender, Referred by,
  Cust. No. (was Patient No.), Address; right Lab ID No., Invoice No.,
  Sample Collected On, Results Entered On (was Sample Received on;
  `lab_orders.received_at`, 0032, the first save in Result entry with a
  value), Report Released On (latest approval). Dates print as
  `08-08-2083 / 4:00 PM`, Nepal time.
- The department's name is centred on its band; a test's method prints on one
  line at 11 px (the box is 12.5 px) (D-242). Every row of a department uses
  the same columns, the Method column floored for the department's longest
  method, so a long method never pushes a row out of line (D-248).
- **Pages (D-244):** the report cuts itself into A4 pages
  (`components/lab/report-pages.tsx`, `lib/report-page.ts`): each page is
  drawn whole, header, its share of the results, then the foot: signatures,
  **"Page X of Y" right under them**, the every-page note, the last-page note
  (last page only), the footer. The results are laid into page-high columns
  (the browser breaks columns by the same rules as pages) and page k shows
  column k; a last foot that does not fit gets a page of its own.
  `@page { margin: 0 }`, so the print dialog's Margins choice (None or
  Default) changes nothing. Until measured, the continuous sheet shows and
  Print waits ("Preparing pages...").
- **Where the signatures print (0040, D-242):** Settings → Lab report →
  "Where the signatures print": **On every page** (the default; image, name
  and designation at the foot of each page) or **On the last page only**.
  Read at print time, so every report, old or new, follows the current
  choice.
- **Signatures cropped to their ink (D-245):** when a report is drawn, each
  signature image is cropped to its ink (3% border, only when it takes off
  more than 5% of a side), so they print the same height. Stored images are
  untouched.
- **Billed-only tests (D-214):** result type "None" (Ultrasound, ECG). Never
  on a lab order, sample, Result entry or the report; listed under its
  package on the bill. Switching a test to None takes its unapproved results
  off open orders.
- **Boxes (D-208):** each profile is its own bordered table headed by its
  name; a department's single tests share one box. Signatures are 66 px tall.
- **Notes (D-216):** Settings → Lab report → Notes on the report: one at the
  foot of every page, one once at the end. A third, **"Last page, under the
  signatures"** (0038, `lab_settings.last_page_note`, D-234), prints once,
  under the signatures and the every-page note on the last page only (a
  disclaimer). The browser draws the repeating foot the same on every page,
  so the report adds a copy of the foot with the note after the results;
  `report-last-page.tsx` works out how full the last page is (the body laid
  into page-high columns) and pushes the copy to the bottom of that page,
  painted over the ordinary foot. If the note does not fit under the results,
  the copy starts a page of its own. Empty prints nothing new. *(Since D-244
  the pages are cut by `report-pages.tsx` and the last-page note sits in the
  last page's own foot; `report-last-page.tsx` is only the first-paint
  fallback's placer.)*
- **Approval (D-209):** no choosing; the active signatures (up to 3, in their
  set order) sign every report.

## Bills already made follow the catalogue (D-240)

Saving a test, profile or package (or **Update bills waiting for results** on
Lab → Profiles / Tests) brings existing lab orders in line with the catalogue
(`syncOpenOrdersToCatalogue`, `repos/lab-orders.ts`): added tests go on,
removed tests come off if nothing was typed, renames follow while the result
is open. A test **added** also reaches orders whose results are all approved,
however old; it waits in Result entry. Approved results are never renamed or
removed, but they **move to the profile table the catalogue now puts them
in**: a test approved on its own and later put inside a profile prints in
that profile's table. Audited as `lab_orders.catalogue_followed`.

## Pages and permissions

| Page | Route | Permission |
|---|---|---|
| Sample collection, labels | `/lab/samples`, `/print/lab-label/[id]` | `lab.samples` |
| Result entry | `/lab/results`, `/lab/results/[orderId]` | `lab.results` |
| Approval | `/lab/approval`, `/lab/approval/[orderId]` | `lab.approve` |
| Reports (print; sent-out tests listed) | `/lab/reports`, `/print/lab-report/[orderId]` | `lab.reports` |
| Send to another lab, bring back | on Result entry and the order page | `lab.results` |
| Order detail | `/lab/orders/[orderId]` | any lab permission; reopen needs `lab.reopen` |
| Tests (list; each test on its own page) | `/lab/tests`, `/lab/tests/new`, `/lab/tests/[id]` | `lab.catalog` |
| Profiles | `/lab/profiles` | `lab.catalog` |
| Packages (profiles and tests at one price, 0029) | `/lab/packages` | `lab.catalog` |
| Outside labs and their price lists | `/settings/lab-partners`, `/settings/lab-partners/[id]` | `lab.catalog` or `clinic.setup` |
| Departments, sample types, report letterhead, signatures | Settings → Laboratory | `lab.catalog` |
| Patient's report | `/r/[token]` | public, rate-limited |

The counter-side send-out pages (`/sendout/*`, `lab.sendout`) and the
Dispatch tab (`lab.dispatch`) were removed by 0027; 0028 takes both keys out
of saved roles.

## Libraries added (Rules §3)

- `qrcode` — the QR on the bill and the report. Loaded only when printing.
- `bwip-js` — Code 128 barcodes on sample labels and reports.
- *(`pagedjs` was removed on 2083-08-09, D-217: the browser lays the report
  out; the letterhead, signatures and page note repeat through the sheet's
  table header and footer, and "Page X of Y" sits in the page margin. Since
  D-244 the report cuts its own A4 pages instead.)*
