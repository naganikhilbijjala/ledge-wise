import { getServerSession } from "next-auth";
import { authOptions, liveUser } from "@/lib/auth";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const session = await getServerSession(authOptions);
  if (!(await liveUser(session?.user?.id))) return new Response("Please sign in", { status: 401 });
  const s = await prisma.bankStatement.findUnique({ where: { id: (await params).id } });
  if (!s) return new Response("Not found", { status: 404 });
  return new Response(s.data, {
    headers: {
      "Content-Type": s.type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(s.fileName).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Only the person who uploaded it, or an admin, can delete it. */
export async function DELETE(_: Request, { params }: Ctx) {
  const session = await getServerSession(authOptions);
  const user = await liveUser(session?.user?.id);
  if (!user) return Response.json({ error: "Please sign in again" }, { status: 401 });
  const { id } = await params;
  const s = await prisma.bankStatement.findUnique({ where: { id }, select: { uploadedById: true, fileName: true, bank: true } });
  if (!s) return Response.json({ ok: true });
  if (!user.isAdmin && s.uploadedById !== user.id) return Response.json({ error: "Only the person who uploaded it can delete it" }, { status: 403 });
  await prisma.$transaction([
    prisma.bankStatement.deleteMany({ where: { id } }),
    prisma.auditLog.create({
      data: { userId: user.id, userName: user.name || user.username, action: "delete", entity: "statement", entityId: id, summary: `Deleted bank statement ${s.fileName} (${s.bank})` },
    }),
  ]);
  return Response.json({ ok: true });
}
