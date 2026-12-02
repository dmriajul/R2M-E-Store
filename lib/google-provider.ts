/**
 * Google OAuth provider registration — isolated so tests can prove the
 * registration gate without importing the whole `lib/auth.ts` graph.
 *
 * Registered **only** when both server-side credentials are present, so a
 * deployment without Google configured still runs Credentials exactly as
 * before (and never shows a provider that cannot work). `profile()` maps
 * Google's OIDC id_token to the stable `providerAccountId` (the `sub` claim);
 * the default would do the same, but being explicit keeps the identity
 * contract visible.
 *
 * The secrets are read from the server environment only; they never reach the
 * browser bundle and are never logged.
 */
import Google from "next-auth/providers/google";

export type GoogleProviderEnv = Record<string, string | undefined>;

/** Env names checked — referenced by docs/tests so a rename cannot drift. */
export const GOOGLE_ENV_KEYS = ["AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"] as const;

export function isGoogleProviderConfigured(env: GoogleProviderEnv = process.env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID?.trim() && env.AUTH_GOOGLE_SECRET?.trim());
}

/**
 * Builds the Google provider, or `null` when credentials are missing/blank.
 * Both must be present — half-configured credentials can never start an
 * OAuth flow, so we fail into "provider absent" rather than a broken button.
 */
export function buildGoogleProvider(env: GoogleProviderEnv = process.env) {
  if (!isGoogleProviderConfigured(env)) return null;
  return Google({
    clientId: env.AUTH_GOOGLE_ID!.trim(),
    clientSecret: env.AUTH_GOOGLE_SECRET!.trim(),
    profile(profile: {
      sub: string;
      name?: string;
      email?: string;
      picture?: string;
    }) {
      return {
        id: profile.sub,
        name: profile.name,
        email: profile.email,
        image: profile.picture,
      };
    },
  });
}
