/** Bank statements uploaded as files. Limits and file checks, shared by the page and the upload route. */

/** Vercel refuses requests over 4.5 MB, so stop a little below that. */
export const MAX_STATEMENT_BYTES = 4 * 1024 * 1024;
export const STATEMENT_ACCEPT = ".pdf,.xls,.xlsx,.csv";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

export type FileCheck = { ok: true; type: string; locked: boolean } | { ok: false; error: string };

/** Looks inside the file, not only at its name. A locked file is kept, but marked: it cannot be read without its password. */
export function checkStatement(name: string, bytes: Uint8Array): FileCheck {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!(ext in TYPES)) return { ok: false, error: "Only PDF or Excel statements from the bank - not photos or screenshots" };
  if (!bytes.length) return { ok: false, error: "The file is empty" };
  if (bytes.length > MAX_STATEMENT_BYTES) return { ok: false, error: "The file is bigger than 4 MB - download it for fewer months" };
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pdf = buf.subarray(0, 1024).includes("%PDF-");
  const zip = buf.subarray(0, 2).toString("latin1") === "PK";
  const ole = buf.subarray(0, 4).toString("hex") === "d0cf11e0";
  const text = !buf.subarray(0, 4096).includes(0);
  if (ext === "pdf") return pdf ? { ok: true, type: TYPES.pdf, locked: buf.includes("/Encrypt") } : { ok: false, error: "This is not a real PDF file" };
  // a password on an .xlsx turns it into the older container format
  if (ext === "xlsx") return zip || ole ? { ok: true, type: TYPES.xlsx, locked: ole } : { ok: false, error: "This is not a real Excel file" };
  // banks often give plain text with an .xls name
  if (ext === "xls") return ole || zip || text ? { ok: true, type: TYPES.xls, locked: false } : { ok: false, error: "This is not a real Excel file" };
  return text ? { ok: true, type: TYPES.csv, locked: false } : { ok: false, error: "This is not a real CSV file" };
}

export const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
