import type { DefaultSession } from "next-auth";
import type { AuthRole, SessionRole } from "@/types";

/**
 * Auth.js module augmentation: the session and JWT carry our user id and role,
 * which is what `middleware.ts` and the admin guard read.
 */
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      /** Already normalised: never the legacy `ADMIN` value. */
      role: SessionRole;
      emailVerified?: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    emailVerified?: Date | boolean | null;
    role?: AuthRole;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    emailVerified?: boolean;
    id?: string;
    role?: SessionRole;
    /** Epoch ms of the last server-side database status/role check. */
    revalidatedAt?: number;
  }
}
