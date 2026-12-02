# Go-live checklist — ClinicNP

For the person doing the install, working through it with the clinic. Nothing
here is optional; each line is something that has gone wrong somewhere before.

Work top to bottom. Anything you cannot tick, write down and settle before the
clinic bills a real patient.

---

## Where Koshi Aarogya Healthcare actually stands  ·  2083-08-03

Kept current so nobody re-does finished work or assumes unfinished work is done.

**Done and verified on the KAHC database:**
Turso database created · 21 migrations applied · pharmacy catalogue loaded
(6,768 items, 14,346 pack units — no prices, reorder levels 0, no stock) ·
`AUTH_SECRET`, `CRON_SECRET` and the phone-alert key pair generated into
`.env.local`.

**Left:**

| | What | Where |
|---|---|---|
| 🔴 | `pnpm db:bootstrap … --clinic` with the real PAN, phone and first Admin | Deploy.md |
| 🔴 | **Connect a private Blob store** — until then nothing is backed up on its own and patient files have nowhere safe to go (§0, §7) | Vercel → Storage; Deploy.md |
| 🔴 | Separate Vercel project, with every variable from `.env.local` | Deploy.md |
| 🟠 | Letterhead image for the bill (the owner is supplying it) | Settings → Company |
| 🟠 | Real user accounts, roles and PINs | Settings → Users |
| 🟠 | Services, rates, doctors, follow-up rules | Settings → Services / Doctors |
| 🟠 | Lab tests and reference ranges — entered by KAHC's lab in-charge, once the Lab module is built | — |
| 🟠 | Prices for the medicines, or let the counter set them as they sell | Items → Set prices |
| ✅ | Opening stock: batch numbers and expiry dates (done 2083-08-16 from MEDI STOCK.xlsx, 39 batches; Memory.md D-237) | Stock → Opening stock |

---

## 0. Before the day

- [ ] **Turso database created**, and its URL and token in hand.
- [ ] **Blob store created with _private_ access** and connected to the
      project. This cannot be changed afterwards — a public store hands out
      permanent, world-readable links, and the app will refuse to use one for
      patient files or backups. If the app says files are being kept "on this
      computer", or Settings → Backup says automatic backups are off, the store
      is public (or missing) and a private one has to be connected. Steps:
      Deploy.md, "The storage has to be a private store".
- [ ] **`AUTH_SECRET`** generated (`openssl rand -base64 32`).
- [ ] **`CRON_SECRET`** generated the same way.
- [ ] Environment variables set in Vercel, all four:
      `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `AUTH_SECRET`, `CRON_SECRET`,
      plus `BLOB_STORE_ID`, which Vercel adds when the private store is
      connected.
- [ ] `pnpm db:migrate` run against the production database, and it reported
      every migration applied with no errors.
- [ ] `pnpm db:bootstrap` run with the clinic's real details. **Not `db:seed`** —
      that one fills the database with clearly-fake sample data for training,
      and a sample price that survives into a real bill is worse than an empty
      catalog.

---

## 1. The clinic's own details

- [ ] **Company name** exactly as it should print on an invoice.
- [ ] **Letterhead image uploaded** under Settings → Company. It is the band
      across the top of every invoice, and it usually carries the PAN
      and DDA numbers, so read them off the image and check them against the
      registration certificate. A wrong number there is wrong on every bill.
- [ ] **PAN** entered and checked against their registration certificate. The
      invoice does not print it — the letterhead does — but the stock-out note
      and the refund note are plain slips with no letterhead, and they use this.
- [ ] **DDA number** entered if they hold one.
- [ ] **Address and phone** as they should appear on a slip a patient carries.
- [ ] **VAT decision confirmed with their accountant**, not assumed. If they are
      registered, switch it on and check that an invoice shows the VAT block. If
      they are not, leave it off — a VAT line on the invoice of a business that
      is not registered is a real problem for them.
- [ ] **Invoice footer** set to whatever they want at the bottom of a bill. It
      is the only line that prints after the total, and it prints on every bill,
      so read it back to them character by character. One clinic's said
      "Billed with ClincNP" — one letter short of the product's own name —
      for its first weeks.
- [ ] **Rounding** decided: on if they round the final amount to the rupee.

There is no print-format choice to make. There is one bill, on A4, and the
letterhead image is what makes it theirs.

---

## 2. Modules

- [ ] **Settings → Modules**: switch on what this clinic actually does. All three
      (Pharmacy, Clinic, Lab), for Koshi Aarogya Healthcare.
- [ ] With the intended modules on, walk the menu and confirm nothing is offered
      that this clinic does not do.

---

## 3. Services, doctors, laboratories

- [ ] **Service groups** reviewed — rename, reorder or add so they match how the
      clinic talks about its own departments.
- [ ] For each group, is it a **consultation group**? The follow-up rule and the
      doctor's per-consultation share only apply to those.
- [ ] **Every service entered**, with the clinic reading the list back:
      - [ ] name as they say it
      - [ ] rate — **verified by the person who sets prices**, not copied from a
            price list of unknown age
      - [ ] does it need a doctor named on the bill
      - [ ] is it sent to an outside laboratory, and what does that laboratory
            charge
      - [ ] does a report come back for it (this drives "Files pending")
      - [ ] follow-up window and follow-up rate, for consultations
      - [ ] VAT, if the clinic is registered
- [ ] **No service still shows the "sample price" mark.** That mark means the
      figure came from a seed script and nobody has confirmed it.
- [ ] **Doctors entered**: name and qualification exactly as they should print,
      NMC number, and — confirmed with the owner — the **share basis and value**.
      Bills already made keep whatever the terms were at the time, so it is
      worth getting right before the first one.
- [ ] **Laboratory partners entered** with PAN, contact and settlement terms.

---

## 4. Medicines and opening stock

- [ ] **Items entered** with their unit ladder (box / strip / tablet). A starter
      catalogue of 478 Nepali products ships in
      `import-templates/pharmacy-items.STARTER.csv` and loads with
      `pnpm db:import-items`; it only ever creates, and skips any brand name
      already present, so it is safe to re-run.
- [ ] **Prices set.** The catalogue arrives with none, deliberately — brand
      names are public and a shop's prices are not, and an invented price that
      reaches a bill is worse than no price. Two ways, and both are fine:
      **Items → Set prices** for a sitting with the price list, or let the
      counter ask the first time each medicine is sold and keep what is typed.
- [x] **Opening stock entered** *(KAHC, 2083-08-16: the 2083-08-15 shelf count, 39 batches, each with its batch number, expiry and an opening move; Memory.md D-237)* — through **Stock → Opening stock**, so every
      figure has a batch number, an expiry and a reason behind it. Not by
      editing numbers.
- [ ] Spot-check five items against the shelf. If the screen and the shelf
      disagree on day one they will never agree again.
- [ ] Check the **Items** list shows no medicine you do not stock. A catalogue
      is easier to delete from now than to explain to a customer later.

---

## 5. Printing

- [ ] Print a **test invoice on the real printer**, on a normal A4 sheet. Check:
      the letterhead image is sharp and not stretched, the BS date, the patient
      block, the service block above the medicine block, **the batch number and
      expiry on every medicine line** (mandatory — compare them with the pack
      that was handed over), one set of totals, and that nothing runs off the
      margin.
      Nothing prints below the total except the one footer line — no signature
      box, and no second PAN line under the letterhead.
- [ ] Print an **OPD slip** and confirm there is room for the doctor to write.
- [ ] Print a **lab dispatch slip** and confirm it names the laboratory.
- [ ] Print a **refund note**.
- [ ] Print a **bill on dues** with part paid: it says *Payment: Dues*, then
      *Paid* and *Balance due* under the total.

---

## 6. People — **do this before anything else goes live**

- [ ] **The `admin` / `admin123` login is gone.** Not changed later, not on the
      list for next week: gone, before the address is given to anybody. It is
      the bootstrap login, it is written in this repository, and while it works
      the public URL signs anybody in as Owner. Either change the password and
      the username, or make a real Owner account and delete `admin`.
- [ ] **One user per person.** Shared logins mean the audit log cannot tell you
      who did anything — and the audit log is the only answer to "who priced
      this at Rs 12" or "who cancelled that bill".
- [ ] Roles set: Admin for the owner, Staff for the counter, Accountant if their
      accountant needs to read the reports.
- [ ] **PINs set** for anyone who switches at the counter.
- [ ] Sign out and sign back in **as a Staff account**, and confirm the counter
      still works and Settings does not open.
- [ ] Whoever works the counter has actually **made a bill themselves** before
      you leave.

---

## 6a. The sign-in screen

The first screen anyone sees, and the only one that is about the software
rather than about the clinic.

- [ ] The **clinic's letterhead** shows above the fields. If it shows their name
      set in plain type instead, no header image has been uploaded (§1).
- [ ] The **support numbers** are right, and the owner knows they are there —
      that screen is what they will be looking at when they cannot get in.
- [ ] Open it on the **shop's own phone or tablet** and confirm the password box
      is the first thing on screen without scrolling.

---

## 7. Backups

- [ ] **Settings → Backup shows the green "Automatic backups are on".** If it
      shows the orange "off", no private store is connected and nothing is
      kept on its own — fix that first (§0).
- [ ] Take a **manual backup** and download it. Keep the file somewhere that is
      not the counter PC: it is the copy that survives losing the whole
      hosting account.
- [ ] The morning after, a **Nightly** row with a **Download** button is in the
      list. Download it.
- [ ] **Restore it into a throwaway database and check it comes back.** A backup
      nobody has ever restored is a hope, not a backup.
- [ ] Know what the old rows are. Rows marked **Not kept** are the nightly
      "Automatic" backups from before C-016: the job wrote down a size and kept
      no file (found 2083-06-05, fixed 2083-06-06, D-138). They stay in the list
      as the honest record, and nothing can be restored from them.
- [ ] Closing the year keeps its own copy first when the private store is
      connected. Without it, the wizard asks for a backup downloaded within the
      last day and will not close until there is one.
- [ ] Explain to the owner, in their words, what a restore does: the whole
      system goes back to that moment, and anything since is gone.

---

## 8. The first real day

- [ ] Register a real patient and bill them, with the clinic watching.
- [ ] **Pull the internet out** and bill another one. Confirm it prints, confirm
      the counter says the work is waiting, and confirm it lands when the
      connection returns.
- [ ] Show the counter what "not sent" looks like and what to do about it.
- [ ] Show the owner: the dashboard, the day close, and where the reports are.
- [ ] Put one bill on **Dues** with part paid, then take the rest from
      **Dues → Receive payment**. Show where it appears on the day close
      (*Left on dues*, *Dues paid back*) and that the bill now says *Dues
      cleared*.
- [ ] Show the **रू / %** switch on the bill discount.
- [ ] Agree who closes the fiscal year, and when.

---

## Afterwards

- [ ] Write the install date, the module choices and anything unusual into
      `prod-docs/Memory.md`.
- [ ] Leave the owner the User Guide.
