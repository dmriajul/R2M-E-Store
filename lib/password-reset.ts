import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { clearFailedLoginAttempts } from "@/lib/auth-attempts";
import { BCRYPT_ROUNDS, findUserByEmail } from "@/lib/data/users";
import type { VerificationRecipient } from "@/lib/email-verification";
import { requireDatabase } from "@/lib/prisma";
import { hashVerificationToken } from "@/lib/verification-tokens";

/** The reset email and the forgot-password page both state this lifetime. */
const LINK_LIFETIME_MS = 30 * 60 * 1000;
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
const MAX_LINKS_PER_WINDOW = 3;

/** Stores a new reset link. Returns null for an unknown, trashed, or rate-limited account alike. */
export async function createPasswordReset(
  email: string,
  now = new Date(),
): Promise<VerificationRecipient | null> {
  const user = await findUserByEmail(email);
  if (!user) return null;
  const token = randomBytes(32).toString("hex");
  return requireDatabase(async (db) => {
    // Clears expired links of every account, so the table needs no clean-up job.
    await db.passwordResetToken.deleteMany({
      where: { createdAt: { lte: new Date(now.getTime() - LIMIT_WINDOW_MS) } },
    });
    const recent = await db.passwordResetToken.count({ where: { userId: user.id } });
    if (recent >= MAX_LINKS_PER_WINDOW) {
      console.warn("[password-reset] No email sent: the account reached its hourly link limit.");
      return null;
    }
    await db.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashVerificationToken(token),
        expires: new Date(now.getTime() + LINK_LIFETIME_MS),
        createdAt: now,
      },
    });
    return { email: user.email, name: user.name, token };
  });
}

/** Sets a new password, once per link. Returns false for an unknown, used, or expired link. */
export async function resetPassword(
  token: string,
  password: string,
  now = new Date(),
): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const validLink = { tokenHash: hashVerificationToken(token), expires: { gt: now } };
  return requireDatabase(async (db) => {
    const link = (await db.passwordResetToken.findFirst({
      where: validLink,
      select: { userId: true, user: { select: { email: true } } },
    })) as { userId: string; user: { email: string } } | null;
    if (!link) return false;
    // bcrypt is slow, so run it only for a valid link and outside the transaction.
    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    const updated = await db.$transaction(async (tx) => {
      // Deleting the link first makes it single use, even if two requests arrive together.
      const claimed = await tx.passwordResetToken.deleteMany({ where: validLink });
      if (claimed.count !== 1) return false;
      await tx.passwordResetToken.deleteMany({ where: { userId: link.userId } });
      const user = await tx.user.updateMany({
        where: { id: link.userId, deletedAt: null },
        data: { password: passwordHash },
      });
      return user.count === 1;
    });
    // The lockout message tells customers to reset their password, so a reset must end it.
    if (updated) clearFailedLoginAttempts(link.user.email);
    return updated;
  });
}
