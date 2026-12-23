import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions, liveUser } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { undoState } from "@/lib/books/undo";

export const dynamic = "force-dynamic";

export default async function BooksLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const user = await liveUser(session.user.id);
  if (!user) redirect("/login?error=Disabled");
  const undo = await undoState(user.id);
  return (
    <Shell user={{ name: user.name || user.username }} undo={undo}>
      {children}
    </Shell>
  );
}
