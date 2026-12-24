import prisma from "@/lib/prisma";
import { INDIA, isTimeZone } from "./dates";

/** Each person's "show times in" choice, kept in Settings as tz:<user id>. Default: India time. */
export const zoneKey = (userId: string) => `tz:${userId}`;

export async function zoneFor(userId: string | null | undefined): Promise<string> {
  if (!userId) return INDIA;
  const s = await prisma.setting.findUnique({ where: { key: zoneKey(userId) } });
  return isTimeZone(s?.value) ? s.value : INDIA;
}
