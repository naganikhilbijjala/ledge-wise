/**
 * Load the separate "Debts" workbook (All Debts, Cleared, Payments from Apr26) into the Debts pages.
 *
 *   npm run import:debts -- "Debts.xlsx"            # dry run: read + report only
 *   npm run import:debts -- "Debts.xlsx" --replace  # REPLACE the debts list and the money log
 *
 * --replace deletes every debt and every money-log line and loads the workbook in their place.
 * The books (Daybook, Masters...) are not touched. Import the books first, so the debts can be
 * linked to the lender accounts by name.
 */
import "dotenv/config";
import { existsSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { readDebtsWorkbook } from "../lib/import/debts-excel";
import { computeDebts, debtTotals, fundLedger } from "../lib/books/debts";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--")) ?? "Debts.xlsx";
  const replace = args.includes("--replace");
  if (!existsSync(file)) throw new Error(`Workbook not found: ${file}`);
  const prisma = new PrismaClient();
  try {
    const accounts = await prisma.account.findMany({ select: { id: true, name: true } });
    console.log(`Reading ${file} ...`);
    const { debts, txns, warnings, workbookBalance } = await readDebtsWorkbook(file, accounts);
    const rows = computeDebts(debts, txns);
    const tot = debtTotals(rows);
    const ledger = fundLedger(txns);
    const inHand = ledger.length ? ledger[ledger.length - 1].balance : 0;
    const active = debts.filter((d) => d.status === "Active");
    console.log(`  ${active.length} active debts, ${debts.length - active.length} cleared, ${txns.length} money-log lines.`);
    for (const k of tot.byKind) console.log(`    ${k.kind.padEnd(14)} ${String(k.count).padStart(3)}  owed ${Math.round(k.owed).toLocaleString("en-IN").padStart(14)}  interest/yr ${Math.round(k.yearlyInterest).toLocaleString("en-IN")}`);
    console.log(`  Total owed ${Math.round(tot.owed).toLocaleString("en-IN")}, interest per year ${Math.round(tot.yearlyInterest).toLocaleString("en-IN")}, lent out ${Math.round(tot.lentOut).toLocaleString("en-IN")}`);
    console.log(`  Money in hand ${Math.round(inHand).toLocaleString("en-IN")} (workbook says ${workbookBalance === null ? "?" : Math.round(workbookBalance).toLocaleString("en-IN")})`);
    console.log(`  Linked to a books account: ${debts.filter((d) => d.accountId).length} of ${debts.length}`);
    if (warnings.length) {
      console.log(`\n${warnings.length} thing(s) to look at:`);
      for (const w of warnings) console.log(`  - ${w}`);
    }
    if (!replace) {
      console.log("\nDry run only. Add --replace to load this into the database.");
      return;
    }
    await prisma.$transaction(async (tx) => {
      await tx.debtTxn.deleteMany();
      await tx.debt.deleteMany();
      await tx.debt.createMany({
        data: debts.map((d) => ({
          ...d,
          takenOn: d.takenOn ? new Date(d.takenOn) : null,
          clearedOn: d.clearedOn ? new Date(d.clearedOn) : null,
        })),
      });
      // createdAt keeps the workbook's order for lines on the same day
      const base = Date.now();
      await tx.debtTxn.createMany({
        data: txns.map(({ seq, ...t }) => ({ ...t, date: new Date(t.date), createdAt: new Date(base + (seq ?? 0) * 1000) })),
      });
      // "go back to a date" can't go back past a reload (lib/books/undo.ts)
      await tx.auditLog.create({
        data: { action: "import", entity: "debts", entityId: "-", summary: `Imported ${debts.length} debts and ${txns.length} money log lines` },
      });
    });
    console.log("\nLoaded.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
