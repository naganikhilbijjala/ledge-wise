/**
 * Load the "Turmeric Business Books" workbook into the database.
 *
 *   npm run import:excel -- "Turmeric Business Books.xlsx"            # dry run: read + report only
 *   npm run import:excel -- "Turmeric Business Books.xlsx" --replace  # REPLACE all book data
 *
 * --replace deletes every account, entry, batch, commodity and transaction type and loads the
 * workbook in their place (users and logins are kept). Safe to run again while the workbook is
 * still the master copy; once people start typing into the app, re-importing would erase that work.
 */
import "dotenv/config";
import { existsSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { readWorkbook } from "../lib/import/excel";
import { SETTING_GST_ACCOUNT } from "../lib/books/constants";
import { todayIST } from "../lib/books/dates";
import { computeBalances, indexBooks } from "../lib/books/engine";
import { numberAll, OTHER_SERIES } from "../lib/books/voucher";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--")) ?? "Turmeric Business Books.xlsx";
  const replace = args.includes("--replace");
  if (!existsSync(file)) throw new Error(`Workbook not found: ${file}`);

  console.log(`Reading ${file} ...`);
  const { books, warnings } = await readWorkbook(file, { today: todayIST() });
  const ix = indexBooks(books);
  const total = [...computeBalances(ix).values()].reduce((s, r) => s + r.balance, 0);
  console.log(
    `  ${books.accounts.length} accounts, ${books.types.length} transaction types, ${books.commodities.length} commodities,` +
      ` ${books.entries.length} daybook entries, ${books.batches.length} batches. Books balance: ${Math.round(total) === 0 ? "OK" : total}`,
  );
  if (warnings.length) {
    console.log(`\n${warnings.length} thing(s) to look at:`);
    for (const w of warnings) console.log(`  - ${w}`);
  }
  if (!replace) {
    console.log("\nDry run only. Add --replace to load this into the database.");
    return;
  }

  const prisma = new PrismaClient();
  try {
    const maxVoucher = Math.max(0, ...books.entries.map((e) => e.voucherNo));
    await prisma.$transaction(
      async (tx) => {
        await tx.entry.deleteMany();
        await tx.batch.deleteMany();
        await tx.txnType.deleteMany();
        await tx.commodity.deleteMany();
        await tx.account.deleteMany();
        await tx.setting.deleteMany({ where: { key: SETTING_GST_ACCOUNT } });

        await tx.account.createMany({
          data: books.accounts.map((a) => ({
            id: a.id,
            name: a.name,
            group: a.group,
            openingBalance: a.opening,
            creditDays: a.creditDays,
            phone: a.phone,
            notes: a.notes,
            interestRate: a.interestRate,
            debtsSheetBalance: a.debtsSheetBalance,
            isFinanceCost: a.isFinanceCost,
            isActive: a.isActive,
            sortOrder: a.sortOrder,
          })),
        });
        await tx.txnType.createMany({ data: books.types });
        await tx.commodity.createMany({ data: books.commodities });
        await tx.batch.createMany({
          data: books.batches.map((b) => ({ ...b, date: b.date ? new Date(b.date) : null })),
        });
        const seriesOf = new Map(books.types.map((t) => [t.id, t.vchSeries]));
        const numbered = numberAll(books.entries, (id) => seriesOf.get(id) ?? OTHER_SERIES);
        await tx.voucherCounter.deleteMany();
        await tx.voucherCounter.createMany({ data: [...numbered.last].map(([key, last]) => ({ key, last })) });
        await tx.entry.createMany({
          data: numbered.entries.map((e) => ({ ...e, date: new Date(e.date) })),
        });
        if (books.gstAccountId) {
          await tx.setting.create({ data: { key: SETTING_GST_ACCOUNT, value: books.gstAccountId } });
        }
        // New vouchers continue after the workbook's last number.
        await tx.$executeRawUnsafe(
          `SELECT setval(pg_get_serial_sequence('book_entries', 'voucherNo'), ${maxVoucher}, true)`,
        );
        await tx.auditLog.create({
          data: {
            action: "import",
            entity: "book",
            entityId: "-",
            summary: `Imported ${books.entries.length} entries from ${file}`,
          },
        });
      },
      { timeout: 120_000 },
    );
    console.log("\nDone. The database now matches the workbook.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
