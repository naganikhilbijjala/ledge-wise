import { createHash } from "crypto";
import { getServerSession } from "next-auth";
import { authOptions, liveUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { checkStatement, MAX_STATEMENT_BYTES } from "@/lib/statements";

export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Save one statement. The file is the request body; its name and bank are in the address. */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = await liveUser(session?.user?.id);
  if (!user) return fail("Please sign in again", 401);
  const q = new URL(req.url).searchParams;
  const fileName = (q.get("name") ?? "").trim().slice(-200);
  const bank = q.get("bank") ?? "";
  if (Number(req.headers.get("content-length") ?? 0) > MAX_STATEMENT_BYTES) return fail("The file is bigger than 4 MB", 413);
  if (!(await prisma.account.count({ where: { name: bank, group: "Bank" } }))) return fail("Pick the bank account first");
  const bytes = new Uint8Array(await req.arrayBuffer());
  const check = checkStatement(fileName, bytes);
  if (!check.ok) return fail(check.error);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const same = await prisma.bankStatement.findUnique({ where: { sha256 }, select: { fileName: true, bank: true } });
  if (same) return fail(`Already uploaded, as "${same.fileName}" under ${same.bank}`, 409);
  const userName = user.name || user.username;
  await prisma.$transaction(async (tx) => {
    const s = await tx.bankStatement.create({
      data: { bank, fileName, type: check.type, size: bytes.length, locked: check.locked, sha256, data: bytes, uploadedById: user.id, uploadedBy: userName },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: { userId: user.id, userName, action: "create", entity: "statement", entityId: s.id, summary: `Uploaded bank statement ${fileName} (${bank})` },
    });
  });
  return Response.json({ ok: true, locked: check.locked });
}
