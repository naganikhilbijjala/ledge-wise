import { withAuth } from "next-auth/middleware";

export default withAuth({
  pages: {
    signIn: "/login",
  },
});

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - /login (auth page)
     * -  (registration page)
     * - /api/auth (NextAuth routes)
     * - /_next/static (static files)
     * - /_next/image (image optimization files)
     * - /favicon.ico, /icon.svg, /apple-icon.png, /logo.svg (tab icon and logo - shown on the login page too)
     * - /manifest.webmanifest, /icons/ (phones fetch these without the login to install the app)
     */
    "/((?!login|api/auth|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|logo.svg|manifest.webmanifest|icons/).*)",
  ],
};
