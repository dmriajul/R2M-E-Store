"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Loader2 } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { AuthFeedback } from "@/components/auth/AuthFeedback";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PasswordStrength } from "@/components/auth/PasswordStrength";
import { Button } from "@/components/ui/button";
import { useAuthFeedback } from "@/hooks/useAuthFeedback";
import { queueAuthSuccess } from "@/lib/auth-flash";
import { isAuthErrorCode } from "@/lib/auth-messages";
import { resetPasswordSchema, type ResetPasswordValues } from "@/lib/validations/auth";

export default function ResetPasswordPage() {
  const feedback = useAuthFeedback();
  const [pending, setPending] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isValid },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
    mode: "all",
  });

  const onSubmit = async (values: ResetPasswordValues) => {
    feedback.clear();
    setPending(true);
    try {
      // The emailed link carries the token after "#", a part browsers never send to the server.
      const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, token }),
      });
      if (response.ok) {
        queueAuthSuccess("PASSWORD_RESET");
        // The button stays disabled while the browser leaves: this link no longer works.
        window.location.assign("/login");
        return;
      }
      const payload: { code?: unknown } = await response.json();
      feedback.show(isAuthErrorCode(payload.code) ? payload.code : "SERVER_ERROR");
    } catch {
      feedback.show("SERVER_ERROR");
    }
    setPending(false);
  };

  return (
    <>
      <title>Set a New Password | MUKRA</title>
      <meta name="description" content="Choose a new password for your MUKRA account." />

      <AuthCard>
        <header className="text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full border border-glass-border bg-primary/10 text-2xl">
            <KeyRound className="size-6 text-primary" aria-hidden />
          </span>
          <h1 className="mt-5 text-3xl font-bold tracking-tight">Set a New Password</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Choose a new password for your account
          </p>
        </header>

        <form
          onChangeCapture={feedback.clear}
          onSubmit={handleSubmit(onSubmit)}
          className="mt-7 flex flex-col gap-5"
          noValidate
        >
          <AuthFeedback message={feedback.message} warning={feedback.warning} onDismiss={feedback.clear} />

          <div className="flex flex-col gap-2">
            <label
              htmlFor="reset-password"
              className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase"
            >
              New Password
            </label>
            <PasswordInput
              id="reset-password"
              aria-describedby={errors.password ? "reset-password-error" : undefined}
              autoComplete="new-password"
              placeholder="••••••••"
              invalid={Boolean(errors.password)}
              {...register("password")}
            />
            <PasswordStrength value={watch("password")} className="mt-1" />
            {errors.password && (
              <p id="reset-password-error" role="alert" className="text-xs text-rose">
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label
              htmlFor="reset-confirm"
              className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase"
            >
              Confirm New Password
            </label>
            <PasswordInput
              id="reset-confirm"
              aria-describedby={errors.confirmPassword ? "reset-confirm-error" : undefined}
              autoComplete="new-password"
              placeholder="••••••••"
              invalid={Boolean(errors.confirmPassword)}
              {...register("confirmPassword")}
            />
            {errors.confirmPassword && (
              <p id="reset-confirm-error" role="alert" className="text-xs text-rose">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            disabled={pending || !isValid}
            aria-busy={pending}
            className="h-13 w-full gap-2 rounded-full bg-primary text-sm font-semibold tracking-[0.16em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_40px_-8px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 motion-safe:hover:scale-[1.01]"
          >
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Save New Password"
            )}
          </Button>
        </form>

        <p className="mt-7 text-center text-sm text-muted-foreground">
          Link expired?{" "}
          <Link
            href="/forgot-password"
            className="font-medium text-primary underline-offset-4 transition-colors duration-300 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Request a new one
          </Link>
        </p>
      </AuthCard>
    </>
  );
}
