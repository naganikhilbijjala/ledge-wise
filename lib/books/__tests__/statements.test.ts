import { describe, expect, it } from "vitest";
import { checkStatement, MAX_STATEMENT_BYTES } from "../../statements";

const b = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));

describe("bank statement files", () => {
  it("takes PDF and Excel, and notices a password", () => {
    expect(checkStatement("Nov.PDF", b("%PDF-1.4 ..."))).toMatchObject({ ok: true, locked: false });
    expect(checkStatement("Nov.pdf", b("%PDF-1.4 ... /Encrypt 5 0 R"))).toMatchObject({ ok: true, locked: true });
    expect(checkStatement("a.xlsx", b("PK\x03\x04"))).toMatchObject({ ok: true, locked: false });
    expect(checkStatement("a.xlsx", b("\xd0\xcf\x11\xe0"))).toMatchObject({ ok: true, locked: true });
    expect(checkStatement("a.xls", b("Txn Date\tDebit"))).toMatchObject({ ok: true });
  });
  it("refuses photos, wrong contents, empty and too big files", () => {
    expect(checkStatement("photo.jpg", b("x")).ok).toBe(false);
    expect(checkStatement("photo.pdf", b("\xff\xd8\xff\x00")).ok).toBe(false);
    expect(checkStatement("a.pdf", b("")).ok).toBe(false);
    expect(checkStatement("a.pdf", new Uint8Array(MAX_STATEMENT_BYTES + 1)).ok).toBe(false);
  });
});
