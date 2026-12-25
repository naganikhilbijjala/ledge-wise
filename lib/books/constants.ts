// Account groups, exactly as on the workbook's Lists sheet.
export const GROUPS = [
  "Cash",
  "Bank",
  "Customer",
  "Farmer / Supplier",
  "Mill / Service",
  "Purchase",
  "Expense",
  "Income",
  "Capital / Loan",
  "Other",
  "Lender",
  "Investment",
  "Borrower",
] as const;

export type Group = (typeof GROUPS)[number];

export const UNITS = ["Quintal", "Bags", "Kg", "Nos"] as const;

// Settings keys
export const SETTING_GST_ACCOUNT = "gstAccountId";

// Entries up to this voucher were made before narrations were asked for, and are left alone.
export const LAST_VOUCHER_BEFORE_NARRATION = 655;

// Plain-English meaning of a balance, same wording as the Balances sheet.
export function balanceMeaning(group: string, balance: number, isGst: boolean): string {
  const b = Math.round(balance * 100) / 100;
  if (isGst) {
    return b < 0 ? "GST still to pay to the government" : b > 0 ? "GST paid in advance" : "Nothing due";
  }
  switch (group) {
    case "Borrower":
      return b > 0 ? "They owe you this money back" : "Settled";
    case "Customer":
      return b > 0 ? "Customer owes you" : b < 0 ? "Advance received" : "Settled";
    case "Lender":
      return b < 0 ? "You owe this lender" : b > 0 ? "Overpaid" : "Cleared";
    case "Farmer / Supplier":
    case "Mill / Service":
      return b < 0 ? "You owe them" : b > 0 ? "Advance paid" : "Settled";
    case "Cash":
    case "Bank":
      return b < 0 ? "Overdraft - you owe the bank" : "Money available";
    case "Investment":
      return "Investment held";
    case "Income":
      return "Total income earned";
    case "Purchase":
      return "Total goods bought";
    case "Expense":
      return "Total spent";
    case "Capital / Loan":
      return b > 0 ? "Reduces owner capital (losses / drawings)" : "Owed to the owner / capital put in";
    default:
      return "Other";
  }
}
