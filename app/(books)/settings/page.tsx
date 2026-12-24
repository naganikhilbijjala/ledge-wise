import { getServerSession } from "next-auth";
import { authOptions, googleEnabled, liveUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { loadBooks } from "@/lib/books/load";
import { RulesSheet, type RuleRow } from "./rules-sheet";
import { GstAccountPicker, TimeZonePicker, UsersPanel } from "./settings-panels";
import { zoneFor } from "@/lib/books/time-zone";

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  const me = await liveUser(session?.user?.id);
  const books = await loadBooks();
  const zone = await zoneFor(me?.id);
  const used = new Map<string, number>();
  for (const e of books.entries) used.set(e.typeId, (used.get(e.typeId) ?? 0) + 1);
  const rows: RuleRow[] = books.types.map((t) => ({ ...t, key: t.id, used: used.get(t.id) ?? 0 }));
  const users = me?.isAdmin
    ? await prisma.user.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, username: true, name: true, email: true, isAdmin: true, isActive: true, lastLoginAt: true, passwordHash: true },
      })
    : [];

  return (
    <div className="flex flex-col gap-4 px-3 pb-4 pt-3">
      <RulesSheet rows={rows} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <GstAccountPicker accounts={books.accounts.map((a) => ({ id: a.id, name: a.name, group: a.group }))} current={books.gstAccountId} />
          <TimeZonePicker zone={zone} />
        </div>
        {me?.isAdmin ? (
          <UsersPanel
            me={me.id}
            googleEnabled={googleEnabled}
            zone={zone}
            users={users.map(({ passwordHash, lastLoginAt, ...u }) => ({ ...u, hasPassword: !!passwordHash, lastLoginAt: lastLoginAt?.toISOString() ?? null }))}
          />
        ) : (
          <div className="card p-4 text-sm text-gray-500">Only an admin can add or change logins.</div>
        )}
      </div>
    </div>
  );
}
