# Claude Instructions for LedgeWise

## Build Instructions
- Do NOT run `npm run build` or `npx tsc` after every change
- Only build when explicitly asked to "build" or "fix build errors"
- Skip automatic build verification unless requested

## Project Context
- Next.js 15 (App Router) + Prisma + PostgreSQL (Neon), Tailwind, next-auth (credentials)
- The app is a software copy of the family workbook "Turmeric Business Books.xlsx"
  (Masters, Rules, Daybook, Processing, Stock, Ledger, Balances, Receivables, P&L, Loans, Dashboard).
  Keep it plain and Excel-like. No fancy features unless asked.
- The workbook holds private business data: never commit it (`*.xlsx` is gitignored).

## Sign-in (invite-only)
- `lib/auth.ts`: credentials (username or email + password) and Google. Google is enabled only when
  `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are set; it admits a Google account only if its verified
  email equals an active `User.email` (managed in Rules & Settings -> Who has access).
- Google OAuth redirect URI: `<NEXTAUTH_URL>/api/auth/callback/google`.
- `liveUser()` re-reads the user on every page / action, so switching a login off takes effect at once.

## Layout
- `app/(books)/*` - all pages (signed-in only). Editable pages use `components/grid/data-grid.tsx`
  + `components/grid/use-sheet.ts` (saves a row when you leave it).
- `lib/books/engine.ts` - ALL calculations (balances, ledger, stock, batches, receivables, P&L, loans,
  dashboard, Check column). Pages only read from it. Pure functions, unit tested.
- `lib/books/actions.ts` - server actions; every change writes an `AuditLog` row (Edit history page) with full
  before/after record copies.
- `lib/books/undo.ts` - Ctrl+Z / Ctrl+Y (your own last change; refused if the record changed since) and
  "Go back to a date" (Edit history), all from the AuditLog; each is itself logged and undoable. Logins are never
  rolled back; can't go back past the last `import` row. Unsaved sheet typing is undone first
  (`components/grid/local-undo.ts`). Buttons + toast: `components/undo-bar.tsx`.
- `lib/import/excel.ts` + `scripts/import-excel.ts` - workbook import.
- DB tables are prefixed `book_*`; the `User` table is shared with the old app.

## Bank statements
- `/statements`: PDF / Excel files kept in `book_bank_statements` (4 MB each: Vercel refuses requests over 4.5 MB). Upload, download
  and delete are routes in `app/api/statements`; checks in `lib/statements.ts`. Stored only - nothing is read into the books.

## Phone app
- Installable web app: `app/manifest.ts`, icons in `public/icons` (made from `app/icon.svg`), "Install app" button in
  `components/install-app.tsx` (menu + login page; phones only, hidden once installed). No service worker on
  purpose: no offline copy of private data. The manifest and icons must stay public in `middleware.ts`,
  and `htmlLimitedBots` in `next.config.mjs` keeps the manifest link in `<head>` (Chrome needs it there).
- Saving on phones: `components/grid/phone-save-bar.tsx` (Cancel / Next / Save, above the keyboard). `use-sheet.ts` also
  saves unsaved rows when the page is left or the phone is locked / switches app, and resends saves that did not get
  through. New rows carry a browser-made `newId`, so a resend updates instead of adding twice (`sentBefore` in actions.ts).

## Accounting model (same as the workbook)
- Every Daybook line moves money FROM one account (Credit) TO another (Debit).
- Balance is signed: + = Dr (they owe us / we hold it), - = Cr (we owe / income).
  balance = opening + debits - credits.
- Account groups: Cash, Bank, Customer, Farmer / Supplier, Mill / Service, Purchase, Expense, Income,
  Capital / Loan, Other, Lender, Investment, Borrower.
- Transaction types (Rules page) list which groups are allowed on FROM / TO. The Check column only warns.
- Voucher numbers (`lib/books/voucher.ts`): three series, S sale / P purchase / V others (`TxnType.vchSeries`, Rules page), each
  from 1 every 1 April. Given out by `VoucherCounter`, never reused. `Entry.voucherNo` is the internal running number, not shown.
- Narration is optional unless the type has `needsNarration` (Rules page, "Narration?"). The Check column warns; the entry
  form will not save without it. Entries up to `LAST_VOUCHER_BEFORE_NARRATION` are never asked.
- GST: one GST % per line, posted to the single GST account chosen in Settings.
  Sale (FROM is Income): customer Dr amount+GST, GST account Cr. Otherwise FROM Cr amount+GST, GST account Dr.
- Stock quantities are in the commodity's own unit (mostly Quintal). Bought = qty on lines TO a Purchase
  account; Sold = qty on lines FROM an Income account; Processing batches move input -> output.
- Cost of stock (`computeStock`): one average per commodity over opening + bought + made; batch inputs are charged at it too, so
  cost of goods sold + closing stock = opening + purchases + processing. (The workbook used the bought rate only: too high.)
- Clicking an item on Stock shows its ledger below the table (`computeStockLedger`, `stock-ledger.tsx`).
- Stock below zero (`stockBelowZero`): yellow box on Stock for items whose stock was negative at the end of any day; red box = negative now.
- Date check (`dateWarning` in `dates.ts`): future, or more than 330 days before the row was first saved (`entered` = createdAt; not today, or
  every old row would be flagged a year later). Daybook Check column, Processing, Money sent & paid. Warns only.
- Processing cost of a batch = expense lines whose Bill/Batch No equals the batch no.
- Loss check on Processing (`lib/books/loss.ts`, pure, tested): usual loss = median of finished batches with the same
  input -> output (4 or more); flagged when more than the chosen 1/2/3/5 points above it (default 2, kept per device).
- Receivables: every debit to a customer is a bill; payments clear the oldest bill first (FIFO).

## Family debts (Debts tab)
- Replaces the separate "Debts.xlsx" workbook (also gitignored). Tables `book_debts` (Debt) and `book_debt_txns`
  (DebtTxn, the money log); payoff incomes in Setting `debts.payoff`. Calculations: `lib/books/debts.ts` (pure, tested).
- Still owed = amount - paidBefore - Principal lines in the log. Money in hand = Sent - (Interest + Principal + Other)
  for lines with fromFund = true.
- Interest due: dues from frequency + due month, on what was owed at the start of that month; interest lines clear the
  oldest due first (or `forMonth`), never a month after the payment. A payment above the due (older rate) shows in full in its month (`over`); with nothing due it is "Paid extra". A Cleared loan never has unpaid interest. Overdraft / Bank loan: any payment in the month pays it (the bank's figure).
  EMI months with nothing logged are "unlogged", not owing.
- `Debt.coversId` (Lent out rows, "Covers loan"): the loan that money pays back when it returns. Only the payoff plan uses it
  (`payoffInput` takes the amount off that loan); the Debts list and the Loans page still show the loan in full.
- An Overdraft with `accountId` owes its Daybook balance today (`overdraftsFromBooks`, applied in `loadDebts`), same as Balances;
  the stored `Debt.amount` is then ignored and not editable. Its monthly interest due = average drawn per day (`drawnByMonth` in the engine)
  x rate x days / 365; months to come use today's balance. That is only an estimate (~): interest in the money log, else "Bank Interest &
  Charges" lines from the account in the Daybook, replaces it (`DuePeriod.source`).
- Interest due (`/debts/interest`): month boxes by default (`month-view.tsx`, data from `dueByMonth`; phones show one month at a time);
  `?view=year` is the wide year table, linked on computers only.
- `Debt.settledTo` ("Interest settled up to"): the terms (rate / due month) changed. First due is one period after it; earlier months show the
  interest really paid. Do not use `takenOn` for this: Progress counts that as a new loan.
- EMI loans: an EMI in the log pays only its own month. "Paid" on Interest due (`payEmi`) adds Sent + Interest (+ Principal, this month only).
- Progress (`/debts/progress`, `lib/books/progress.ts`): month-end debt, with overdrafts from their Daybook balance. Principal with fromFund = false is a loan transfer, never "principal paid". The plan line is `simulatePayoff` from the first month.
- Loans page (`/loans`, "Check against books") compares lender balances with the debts linked by `Debt.accountId`.
  `Account.debtsSheetBalance` is no longer used (kept in the DB).
- `npm run import:debts -- "Debts.xlsx"` - dry run; `--replace` wipes and reloads only the debt tables.
  Run it after `import:excel --replace` (that one deletes accounts, which unlinks debts).

## Commands
- `npm test` - engine tests + parity test against the workbook (skipped if the .xlsx is absent;
  override path with `BOOKS_XLSX`).
- `npm run import:excel -- "Turmeric Business Books.xlsx"` - dry run; add `--replace` to wipe the
  book tables (users kept) and load the workbook.
- `npm run create-user -- <username> <password> "<Full name>" [--admin]`
- `npm run db:push` - apply `prisma/schema.prisma`.
