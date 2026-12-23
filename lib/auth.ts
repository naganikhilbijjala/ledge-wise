import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { compare } from "bcryptjs";
import prisma from "@/lib/prisma";

/**
 * Sign-in is invite-only. A person gets in when an admin has added a login for them (Rules & Settings -> Logins):
 *  - username + password, or
 *  - "Sign in with Google", allowed only when the Google account's email equals the login's email.
 * Google is offered only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
 */
export const googleEnabled = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

const normEmail = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) return null;
        const login = credentials.username.trim().toLowerCase();
        // you may type the username or the email you were added with
        const user = await prisma.user.findFirst({
          where: { OR: [{ username: login }, { username: credentials.username.trim() }, { email: login }] },
        });
        if (!user || !user.isActive || !user.passwordHash) return null;
        if (!(await compare(credentials.password, user.passwordHash))) return null;
        await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        return { id: user.id, name: user.name, email: user.email, username: user.username, isAdmin: user.isAdmin };
      },
    }),
    ...(googleEnabled
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            // always show the account chooser, so a shared computer does not silently reuse someone's Google login
            authorization: { params: { prompt: "select_account" } },
            profile(p) {
              return { id: p.sub, name: p.name, email: p.email, image: p.picture, username: "", isAdmin: false };
            },
          }),
        ]
      : []),
  ],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      const email = normEmail(profile?.email);
      const verified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
      if (!email || verified === false) return "/login?error=GoogleEmail";
      try {
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) return `/login?error=NotInvited&email=${encodeURIComponent(email)}`;
        if (!user.isActive) return "/login?error=Disabled";
        await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        return true;
      } catch (e) {
        // never let a database hiccup turn into a raw 500 page with the error in the address bar
        console.error("Google sign-in check failed:", e);
        return "/login?error=Server";
      }
    },
    async jwt({ token, user, account, profile }) {
      if (account?.provider === "google") {
        // the token must carry OUR user, not the Google profile
        const u = await prisma.user.findUnique({ where: { email: normEmail(profile?.email) } });
        if (u) {
          token.id = u.id;
          token.username = u.username;
          token.isAdmin = u.isAdmin;
          token.name = u.name;
        }
      } else if (user) {
        token.id = user.id;
        token.username = user.username;
        token.isAdmin = user.isAdmin;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.username = token.username as string;
        session.user.isAdmin = token.isAdmin as boolean;
        session.user.name = (token.name as string | undefined) ?? session.user.name;
      }
      return session;
    },
  },
  debug: process.env.NODE_ENV === "development",
};

/**
 * The signed-in person as the database has them NOW: a login an admin switched off (or demoted)
 * loses access at their next click, not when their 30-day session runs out.
 */
export async function liveUser(sessionUserId: string | undefined) {
  if (!sessionUserId) return null;
  const u = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { id: true, name: true, username: true, isAdmin: true, isActive: true },
  });
  return u?.isActive ? u : null;
}
