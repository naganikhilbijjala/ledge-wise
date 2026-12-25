import { getServerSession } from "next-auth";
import { PageHeader } from "@/components/shell";
import { authOptions, liveUser } from "@/lib/auth";
import { fmtAt } from "@/lib/books/dates";
import { zoneFor } from "@/lib/books/time-zone";
import prisma from "@/lib/prisma";
import { fmtSize } from "@/lib/statements";
import { StatementsList, UploadBox } from "./upload";

export const dynamic = "force-dynamic";

export default async function StatementsPage() {
  const session = await getServerSession(authOptions);
  const [user, zone, banks, files] = await Promise.all([
    liveUser(session?.user?.id),
    zoneFor(session?.user?.id),
    prisma.account.findMany({ where: { group: "Bank", isActive: true }, orderBy: { sortOrder: "asc" }, select: { name: true } }),
    prisma.bankStatement.findMany({
      orderBy: [{ bank: "asc" }, { createdAt: "desc" }],
      select: { id: true, bank: true, fileName: true, size: true, locked: true, uploadedBy: true, uploadedById: true, createdAt: true },
    }),
  ]);
  return (
    <div className="pb-6">
      <PageHeader title="Bank statements" sub="Upload the statements downloaded from the bank, so the Daybook can be checked against them." />
      <div className="space-y-4 px-4">
        <UploadBox banks={banks.map((b) => b.name)} />
        <StatementsList
          files={files.map((f) => ({
            id: f.id,
            bank: f.bank,
            fileName: f.fileName,
            size: fmtSize(f.size),
            locked: f.locked,
            by: f.uploadedBy,
            when: fmtAt(f.createdAt, zone),
            canDelete: !!user && (user.isAdmin || f.uploadedById === user.id),
          }))}
        />
      </div>
    </div>
  );
}
