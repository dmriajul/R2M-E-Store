"use client";

import { useState } from "react";
import { toast } from "sonner";
import { getProviders, signIn, type SignInResponse } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { clearIdentityCaches } from "@/lib/session-cache";
import { queueAuthSuccess } from "@/lib/auth-flash";
import { safeCallbackPath } from "@/lib/auth-redirect";
import { AUTH_MESSAGES, loginErrorCode, loginErrorMessage } from "@/lib/auth-messages";

/**
 * Brand marks as inline SVG (lucide-react v1 dropped brand icons).
 */

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4" focusable="false">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.86c2.26-2.09 3.56-5.17 3.56-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.29V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.7 0 3.99 2.47 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

/**
 * Where to land after a successful social sign-in (middleware adds ?callbackUrl=).
 * Same origin-guarded source the Credentials form uses.
 */
function currentCallbackUrl(): string {
  return safeCallbackPath(
    new URLSearchParams(
      typeof window === "undefined" ? "" : window.location.search,
    ).get("callbackUrl"),
    typeof window === "undefined" ? "" : window.location.origin,
  );
}

/**
 * "Continue with Google" — the only social sign-in method.
 *
 * Runs the real Auth.js OAuth flow (Auth.js keeps its CSRF, `state` and PKCE
 * checks), then hard-navigates to the origin-guarded callback URL on success.
 * The same button signs existing Google customers in and creates a new
 * customer account on first use; account-linking rules live server-side in
 * `lib/data/google-oauth.ts`. When Google is not configured on a deployment
 * the button stays visible but explains that Google sign-in is unavailable.
 */
export function SocialButtons() {
  const [googlePending, setGooglePending] = useState(false);

  const onGoogleSignIn = async () => {
    if (googlePending) return;
    setGooglePending(true);
    try {
      /* Is the provider registered on THIS deployment? `signIn()` navigates
         away to Auth.js's built-in page when it is not — check first so a
         server without Google configured shows one clear message instead. */
      const providers = await getProviders();
      if (!providers?.google) {
        // AUTH_MESSAGES key, not an Auth.js error type: loginErrorMessage()
        // would fall back to the generic server error for this code.
        toast.warning(AUTH_MESSAGES.GOOGLE_UNAVAILABLE);
        return;
      }

      const result: SignInResponse = await signIn("google", {
        redirect: false,
        callbackUrl: currentCallbackUrl(),
      });

      if (!result || result.error || !result.ok) {
        // `code` carries Credentials/our rejection categories; OAuth failures
        // arrive as the `error` type (e.g. Configuration) — map either through
        // the fixed table so each safe category gets its own understandable,
        // non-sensitive message. Unknown categories keep the generic fallback.
        const code = loginErrorCode(result?.code ?? result?.error);
        if (code === "SERVER_ERROR") {
          toast.warning(loginErrorMessage(code), {
            description: "Google sign-in did not complete. Please try again, or sign in with your email and password.",
          });
        } else {
          toast.warning(loginErrorMessage(code));
        }
        return;
      }

      /* Drop whatever the previous identity left cached *before* the next page
         loads — so an admin never opens the console on a shopper's data, and a
         shopper never inherits an operator's session data. */
      clearIdentityCaches();

      queueAuthSuccess("SIGNED_IN");

      window.location.assign(result.url || "/");
    } catch {
      toast.warning(loginErrorMessage("SERVER_ERROR"), {
        description: "Google sign-in did not complete. Please try again, or sign in with your email and password.",
      });
    } finally {
      setGooglePending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      onClick={onGoogleSignIn}
      disabled={googlePending}
      aria-busy={googlePending}
      className="h-12 w-full gap-2.5 rounded-full border-glass-border bg-glass text-sm font-medium transition-all duration-400 ease-[var(--ease-luxe)] hover:border-primary/40 hover:bg-white/8 hover:text-foreground"
    >
      {GoogleMark()}
      {googlePending ? "Connecting to Google…" : "Continue with Google"}
    </Button>
  );
}
