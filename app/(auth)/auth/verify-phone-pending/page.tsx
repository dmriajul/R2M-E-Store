import Link from "next/link";
import { MessageSquareCheck } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { VerifyPhoneForm } from "@/components/auth/VerifyPhoneForm";

export const metadata = { title: "Verify your phone | MUKRA" };

export default function VerifyPhonePendingPage() {
  return (
    <AuthCard>
      <MessageSquareCheck aria-hidden className="mx-auto mb-5 size-10 text-primary" />
      <h1 className="text-center text-3xl font-bold">Verify your phone</h1>
      <p className="mt-4 text-center text-sm leading-7 text-muted-foreground">
        Enter the 6-digit code we sent by SMS to finish setting up your account.
      </p>
      <p className="mt-3 text-center text-xs leading-6 text-muted-foreground">
        Didn&apos;t get it? Check the number above, then request a new code — up to three per hour.
      </p>
      <VerifyPhoneForm />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Please verify your phone before signing in. You can still{" "}
        <Link href="/shop" className="text-primary underline underline-offset-4">
          browse the shop
        </Link>{" "}
        while you wait.
      </p>
    </AuthCard>
  );
}
