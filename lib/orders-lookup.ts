/**
 * Resolves the caller's order-history lookup from an Auth.js session.
 *
 * - A session with an id looks up by owner id **and** email (email remains in
 *   the predicate so orders created before an id existed still resolve).
 * - A legacy session with only an email falls back to the email path alone —
 *   phone-only accounts always carry their id once signed in.
 * - No id and no email → null (the caller answers 401).
 */
export function ordersLookupFromSession(session: {
  user?: { id?: string; email?: string | null; phoneVerified?: boolean };
} | null): { userId?: string; email: string } | null {
  const userId = session?.user?.id?.trim() || undefined;
  const email = session?.user?.email ?? undefined;
  if (!userId && !email) return null;
  const lookup: { userId?: string; email: string } = { email: email ?? "" };
  if (userId) lookup.userId = userId;
  return lookup;
}
