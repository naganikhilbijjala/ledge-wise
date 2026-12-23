/**
 * Create a login, or reset an existing one's password.
 *   npm run create-user -- <username> <password> "<Full name>" [--admin]
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--admin");
  const isAdmin = process.argv.includes("--admin");
  const [username, password, name] = args;
  if (!username || !password) throw new Error('Usage: npm run create-user -- <username> <password> "<Full name>" [--admin]');
  if (password.length < 6) throw new Error("Password must be at least 6 characters");
  const prisma = new PrismaClient();
  try {
    const passwordHash = await hash(password, 12);
    const user = await prisma.user.upsert({
      where: { username },
      update: { passwordHash, isActive: true, ...(isAdmin ? { isAdmin } : {}), ...(name ? { name } : {}) },
      create: { username, passwordHash, name: name || username, isAdmin },
    });
    console.log(`Saved user "${user.username}"${user.isAdmin ? " (admin)" : ""}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
