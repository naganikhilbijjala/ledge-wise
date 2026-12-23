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
- `lib/books/actions.ts` - server actions; every change writes an `AuditLog` row (Edit history page).
- `lib/import/excel.ts` + `scripts/import-excel.ts` - workbook import.
- DB tables are prefixed `book_*`; the `User` table is shared with the old app.

## Accounting model (same as the workbook)
- Every Daybook line moves money FROM one account (Credit) TO another (Debit).
- Balance is signed: + = Dr (they owe us / we hold it), - = Cr (we owe / income).
  balance = opening + debits - credits.
- Account groups: Cash, Bank, Customer, Farmer / Supplier, Mill / Service, Purchase, Expense, Income,
  Capital / Loan, Other, Lender, Investment, Borrower.
- Transaction types (Rules page) list which groups are allowed on FROM / TO. The Check column only warns.
- GST: one GST % per line, posted to the single GST account chosen in Settings.
  Sale (FROM is Income): customer Dr amount+GST, GST account Cr. Otherwise FROM Cr amount+GST, GST account Dr.
- Stock quantities are in the commodity's own unit (mostly Quintal). Bought = qty on lines TO a Purchase
  account; Sold = qty on lines FROM an Income account; Processing batches move input -> output.
- Processing cost of a batch = expense lines whose Bill/Batch No equals the batch no.
- Receivables: every debit to a customer is a bill; payments clear the oldest bill first (FIFO).

## Commands
- `npm test` - engine tests + parity test against the workbook (skipped if the .xlsx is absent;
  override path with `BOOKS_XLSX`).
- `npm run import:excel -- "Turmeric Business Books.xlsx"` - dry run; add `--replace` to wipe the
  book tables (users kept) and load the workbook.
- `npm run create-user -- <username> <password> "<Full name>" [--admin]`
- `npm run db:push` - apply `prisma/schema.prisma`.
