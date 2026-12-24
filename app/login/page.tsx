"use client";

import { Suspense, useEffect, useState } from "react";
import { getProviders, signIn, signOut } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { InstallApp } from "@/components/install-app";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";

/** Messages for /login?error=... (from our Google check or from NextAuth). */
function errorText(code: string | null, email: string | null): string {
  switch (code) {
    case null:
      return "";
    case "NotInvited":
      return `${email ?? "This Google account"} has not been given access. Ask the admin to add this email under Rules & Settings → Who has access.`;
    case "Disabled":
      return "Your access has been switched off. Ask the admin if this is a mistake.";
    case "GoogleEmail":
      return "Google did not confirm an email for this account. Try another Google account.";
    case "Server":
      return "Could not check your access just now. Please try again in a minute.";
    case "CredentialsSignin":
      return "Invalid username or password";
    case "OAuthAccountNotLinked":
    case "OAuthCallback":
    case "OAuthSignin":
      return "Google sign-in did not finish. Please try again.";
    default:
      return "Could not sign in. Please try again.";
  }
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="mr-2 h-4 w-4" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(() => errorText(params.get("error"), params.get("email")));
  const [google, setGoogle] = useState(false);

  useEffect(() => {
    getProviders().then((p) => setGoogle(!!p?.google)).catch(() => {});
    // a switched-off login may still hold a session cookie: clear it
    if (params.get("error") === "Disabled") signOut({ redirect: false }).catch(() => {});
  }, [params]);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    username: "",
    password: "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const result = await signIn("credentials", {
        username: formData.username,
        password: formData.password,
        redirect: false,
      });

      if (result?.error) {
        setError("Invalid username or password");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch {
      setError("An error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="LedgeWise logo" width={64} height={64} className="mx-auto mb-4 h-16 w-16 drop-shadow-sm" />
        <CardTitle className="text-2xl">LedgeWise</CardTitle>
        <p className="text-gray-500 text-sm mt-1">
          Turmeric business books
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              type="text"
              placeholder="Username or email"
              value={formData.username}
              onChange={(e) =>
                setFormData((p) => ({ ...p, username: e.target.value }))
              }
              required
              autoFocus
              autoComplete="username"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter password"
                value={formData.password}
                onChange={(e) =>
                  setFormData((p) => ({ ...p, password: e.target.value }))
                }
                required
                autoComplete="current-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600"
                aria-label={showPassword ? "Hide password" : "Show password"}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            className="w-full h-11"
            variant="warning"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              <>
                <Lock className="mr-2 h-4 w-4" />
                Sign In
              </>
            )}
          </Button>
        </form>

        {google && (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-gray-400">
              <span className="h-px flex-1 bg-gray-200" /> or <span className="h-px flex-1 bg-gray-200" />
            </div>
            <Button
              type="button"
              variant="outline"
              className="w-full h-11"
              disabled={isLoading}
              onClick={() => {
                setIsLoading(true);
                signIn("google", { callbackUrl: "/" });
              }}
            >
              <GoogleIcon /> Sign in with Google
            </Button>
            <p className="mt-2 text-center text-xs text-gray-500">Only Google accounts the admin has added can sign in.</p>
          </>
        )}
        <InstallApp className="mx-auto mt-4 flex items-center gap-2 px-3 py-2 text-sm font-medium text-amber-800" />
      </CardContent>
    </Card>
  );
}

function LoginSkeleton() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <div className="mx-auto w-16 h-16 bg-gray-200 rounded-xl animate-pulse mb-4" />
        <div className="h-8 w-32 bg-gray-200 rounded animate-pulse mx-auto" />
        <div className="h-4 w-48 bg-gray-200 rounded animate-pulse mx-auto mt-2" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-10 bg-gray-200 rounded animate-pulse" />
        <div className="h-10 bg-gray-200 rounded animate-pulse" />
        <div className="h-11 bg-gray-200 rounded animate-pulse" />
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-amber-50 to-orange-100 p-4">
      <Suspense fallback={<LoginSkeleton />}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
