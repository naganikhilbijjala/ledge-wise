import { PageHeader } from "@/components/shell";

const CHEAT: [string, string, string, string][] = [
  ["Drew cash from the bank", "Bank Withdrawal", "the bank", "Cash in Hand"],
  ["Deposited cash into the bank", "Bank Deposit", "Cash in Hand", "the bank"],
  ["Bought fingers from a farmer, pay later", "Purchase", "Farmer - <name>", "Purchase  (+ commodity & quantity)"],
  ["Bought and paid cash on the spot", "Purchase", "Cash in Hand", "Purchase  (+ commodity & quantity)"],
  ["Paid the farmer his pending money", "Payment to Farmer", "Cash / Bank", "Farmer - <name>  (no quantity)"],
  ["Sent fingers to the mill, got powder back", "—", "—", "NOT a Daybook entry: one row on Processing"],
  ["Mill charge for a batch", "Mill / Polishing Charge", "the mill", "Polishing / Milling Charges  (Batch No in Bill / Batch)"],
  ["Lorry, coolie, gunny bags, market cess", "Transport / Labour / Packing / Market Cess", "Cash in Hand", "the expense head"],
  ["SOLD powder on credit", "Credit Sale", "Sale", "<customer>  (+ Bill No, commodity, quantity)"],
  ["SOLD for cash on the spot", "Cash Sale", "Sale", "Cash in Hand  (+ commodity & quantity)"],
  ["Customer paid", "Payment Received", "<customer>", "Bank / Cash  (clears his oldest bill first)"],
  ["Sale already paid by advance", "Sale Against Advance", "Sale", "<customer>"],
  ["Bank charged interest or fees", "Bank Interest / Charges", "the bank", "Bank Interest & Charges"],
  ["Paid interest to a lender", "Interest Paid", "Cash / Bank", "Interest on Loans  (lender in Party)"],
  ["Took a loan / repaid a loan", "Loan Taken / Loan Principal Repaid", "lender / Cash or Bank", "Cash or Bank / lender"],
  ["You or your brother paid a lender directly", "Loan Repaid by Owner", "Capital from <your name>", "the lender"],
  ["Money taken home for household", "Personal / Household Drawing", "Cash in Hand", "Owner Drawings"],
  ["1% commission on a cash purchase", "Commission Received", "Commision and CC", "Cash in Hand"],
  ["Paid GST to the department", "GST", "the bank", "G S T"],
  ["Lent money to an outsider / got it back", "Money Lent Out / Money Lent Returned", "Cash or Bank / borrower", "borrower / Cash or Bank"],
];

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-amber-800">{children}</h2>;
}

export default function HelpPage() {
  return (
    <div className="max-w-5xl pb-10">
      <PageHeader title="How to run the books" sub="Same rules as the workbook. Only the Daybook needs daily typing." />
      <div className="px-4 text-sm leading-relaxed text-gray-700">
        <H>The only rule you need</H>
        <p>
          Every transaction has two sides. Money (or goods) <b>goes out of</b> one place - the <b>FROM</b> account - and <b>comes in to</b>{" "}
          another - the <b>TO</b> account. Write both on one Daybook line.
        </p>

        <H>Daily routine (2 minutes)</H>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the <b>Daybook</b>. The cursor is already on the blank line at the bottom.</li>
          <li>
            Type the date (just <b>5</b> means the 5th of this month), press <b>Enter</b>. Type a few letters of the transaction type and press{" "}
            <b>Enter</b> - FROM and TO are often filled in for you. Fix them if needed, then the Amount.
          </li>
          <li>
            Goods physically moved? Also fill <b>Commodity</b> and <b>Quantity</b> - on the purchase or sale line only, never on the payment
            lines.
          </li>
          <li>
            <b>Vch No</b> fills itself: sales are S-0001, S-0002..., purchases P-0001..., everything else V-0001... All start again from 1
            every 1 April. A deleted number is not used again.
          </li>
          <li>
            <b>Narration</b> is optional for sales, purchases, payments and other clear entries. It is needed for Other, Other Expense,
            Drawings and Payment Sent: write what it was for.
          </li>
          <li>Official GST invoice? Type the <b>GST %</b>. The GST and the total fill themselves in.</li>
          <li>
            Look at <b>Check</b>. It must say <span className="text-green-700">OK</span>. A pink row tells you exactly what is wrong. It warns,
            it never blocks.
          </li>
          <li>Move to another line and the row saves itself (a green tick appears). That is all.</li>
        </ol>

        <H>Keys</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>Typing replaces a box · <b>Enter</b> saves the box and jumps to the next one (like Tally) · <b>Esc</b> cancels.</li>
          <li>Arrow keys move around · <b>Delete</b> clears a box · <b>Ctrl+Delete</b> deletes the whole row (asks first).</li>
          <li>
            On a phone: tap a box once to select it, tap again to type. A bar appears with <b>Next</b> (go to the next box) and{" "}
            <b>Save</b>. Forgot to tap Save? The row still saves itself when you go to another row or page, or lock the phone or switch app.
            Only a row that is missing something (like the amount) cannot be saved - the bar tells you what.</li>
          <li>You can copy rows in Excel and paste them into the Daybook with <b>Ctrl+V</b>.</li>
          <li>Grey columns are worked out automatically.</li>
          <li>
            Prefer a form? Click <b>+ New entry</b> at the top of the Daybook, or the <b>pencil</b> at the end of a row to change it.
            <b> Save &amp; add another</b> keeps the date and type for the next line.
          </li>
          <li>
            Pick the <b>Transaction Type</b> first: FROM and TO then list only the accounts that type allows (set on the Rules page),
            and TO never offers the FROM account.
          </li>
          <li>
            Every table sorts and filters like Excel: click a heading to sort (click again to reverse), or its <b>▾</b> to tick which
            values to show. Unsaved and blank rows always stay at the bottom. <b>clear</b> in the bottom bar puts it back.
          </li>
        </ul>

        <H>On your phone, as an app</H>
        <p>
          Open the menu and tap <b>Install app</b> (it is on the sign-in page too). LedgeWise then has its own icon on the home screen and
          opens full screen. It shows the same live books, so it still needs the internet.
        </p>

        <H>Cheat sheet</H>
        <div className="overflow-auto rounded border border-gray-300 bg-white">
          <table className="sheet w-full">
            <thead>
              <tr>
                <th>What happened</th>
                <th>Transaction Type</th>
                <th>FROM (goes out of)</th>
                <th>TO (comes in to)</th>
              </tr>
            </thead>
            <tbody>
              {CHEAT.map((r) => (
                <tr key={r[0]}>
                  {r.map((c, i) => (
                    <td key={i} className={i === 0 ? "font-medium" : ""}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <H>Fingers and powder are two different things</H>
        <p>
          You buy Turmeric Fingers and sell Turmeric Powder (or Polish). What turns one into the other is a batch on <b>Processing</b>: fingers
          in, powder out, the loss works itself out. Put the batch number on the mill charge in the Daybook and the true cost of a quintal of
          powder appears on Processing and Stock.
        </p>
        <p className="mt-2">
          <b>Loss check:</b> Processing compares each batch with the usual loss (the middle batch) of the same kind of processing and marks it
          red when it lost clearly more. A red row is a reason to ask, not proof: damp fingers, a different mill or a typing mistake do the
          same. If a little goes missing from every batch, that looks usual here - weigh one batch in and out yourself to compare.
        </p>
        <p className="mt-2">
          <b>Date check:</b> a date in the future, or almost a year before the day it was typed, is marked in red on the Daybook, Processing and
          Money sent &amp; paid. It is nearly always the wrong year. It only warns; the line is still saved.
        </p>

        <H>Golden rules</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>Quantity goes ONCE per lot of goods - on the purchase line and the sale line. Never on payment, mill or lorry lines.</li>
          <li>Always put the Bill No on a credit sale. Receipts do not need it - payments clear the oldest bill first.</li>
          <li>New customer, farmer or expense head? Add it on the blank row in <b>Masters</b> first. Renaming later is safe.</li>
          <li>
            A mistake can simply be corrected - the app keeps every change in <b>Edit history</b> with who made it, so the trail stays honest.
            Changed or deleted something by mistake? Press <b>Ctrl+Z</b> (or <b>Undo</b> at the bottom of the menu) straight away -
            it takes back your last change, and again for the one before. <b>Ctrl+Y</b> puts it back. To put the whole books back to how
            they were at a time, open <b>Edit history</b> and use <b>Go back to a date</b> (or <b>Go back to here</b> on a row).
          </li>
        </ul>

        <H>Family debts (the Debts tab)</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>Debts list</b>: every loan - private lenders, the SBI overdrafts, EMI loans, ECLGS - with the rate, how often interest is paid
            and the month it falls due. Still owed = amount taken - principal paid. Money lent to others is kept at the bottom, not counted.
          </li>
          <li>
            <b>Money sent &amp; paid</b>: the log. When Sunny, Venny or Amma send money to Nana, add a <b>Sent</b> line. When Nana pays
            interest or a loan back, add an <b>Interest</b> or <b>Principal</b> line and pick the loan. <b>Money in hand</b> = everything sent
            - everything paid. If a payment was made with other money (loan money, business cash), untick <b>From money sent</b>.
          </li>
          <li>
            <b>Interest due</b>: whose interest falls due each month, with the month&apos;s total on top. On a phone use the arrows, or tap a month in
            the list; on a computer <b>Year table</b> shows the whole year in one sheet. Green is paid, red is not. Payments clear the oldest
            month first, never a month still to come; to pay early or for a particular month, fill <b>For month</b>. If a lender&apos;s rate or due month
            changes, fill <b>Interest settled up to</b> on the Debts list, so the new terms count only from then. EMIs not in the log yet
            are listed with a <b>Paid</b> button, which adds the lines for you.
          </li>
          <li>
            <b>Payoff plan</b>: type what can go to the debts each month. It shows what must be paid just to stand still, what is left for
            principal, the order to clear the loans (highest rate first) and when you would be debt-free - with &quot;what if&quot; amounts.
          </li>
          <li>
            <b>Progress</b>: total debt at each month end against the payoff plan, interest and principal paid each month, and new loans
            taken. A loan paid off with another loan is shown as a transfer, not as principal paid.
          </li>
          <li>
            <b>Check against books</b>: compares each lender in the Daybook with the Debts list, so a missed entry on either side shows up.
          </li>
        </ul>

        <H>Setting up and backups</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>Masters</b>: opening balances (Dr = you hold it / they owe you, Cr = you owe it), Credit Days for customers, interest rates for
            lenders.
          </li>
          <li>
            <b>Stock</b>: opening quantity and rate for each commodity, and Other Loss after a physical count. Click an item to see its
            ledger below: monthly totals with average purchase and sale rate, then every purchase, sale and batch. A yellow box says when an
            item went below zero: the opening stock is too low, a purchase or batch is missing, or a date is wrong.
          </li>
          <li>
            <b>Rules &amp; Settings</b>: which accounts belong on each side of a transaction type, the GST account, and logins.
          </li>
          <li>
            The <b>Excel</b> button on the Daybook downloads everything as a workbook - keep one as a backup now and then.
          </li>
        </ul>

        <H>Who can sign in</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Only people listed under <b>Rules &amp; Settings → Who has access</b>. An admin adds them with a password, a Google email, or both.
          </li>
          <li>
            <b>Sign in with Google</b> works only when the Google account&apos;s email is the one on their login. Any other Google account is
            turned away.
          </li>
          <li>
            To take someone&apos;s access away, untick <b>Active</b>. It ends at their next click; their past changes stay in Edit history.
          </li>
          <li>
            The Google button appears once the app owner has set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> on the
            server.
          </li>
        </ul>
      </div>
    </div>
  );
}
