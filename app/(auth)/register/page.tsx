"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { TurnstileCaptcha } from "@/components/TurnstileCaptcha";
import { CaptchaBypassNotice } from "@/components/auth/CaptchaBypassNotice";
import { useTurnstile } from "@/hooks/useTurnstile";
import { authErrorMessage, isAuthErrorCode, type AuthErrorCode } from "@/lib/auth-messages";
import {
  consumeFormTurnstileToken,
  isTurnstileBypassed,
  TURNSTILE_RESPONSE_FIELD,
} from "@/lib/turnstile-shared";
import { AuthFeedback } from "@/components/auth/AuthFeedback";
import { useAuthFeedback } from "@/hooks/useAuthFeedback";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Mail, Phone, Sparkles, User } from "lucide-react";
import { queueAuthSuccess } from "@/lib/auth-flash";
import { registerSchema, type RegisterValues } from "@/lib/validations";
import { AuthCard } from "@/components/auth/AuthCard";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PasswordStrength } from "@/components/auth/PasswordStrength";
import { SocialButtons } from "@/components/auth/SocialButtons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";

const FIELD_CLASS =
  "h-12 rounded-xl border-glass-border bg-[#1A1A1A] pl-10 text-sm transition-colors duration-300 focus-visible:border-primary/60 focus-visible:ring-primary/25 aria-[invalid=true]:border-rose/60";

export default function RegisterPage() {
  const captcha = useTurnstile();
  /* `next dev` only — production and test builds keep the real challenge. */
  const captchaBypassed = isTurnstileBypassed();
  const feedback = useAuthFeedback();
  const formRef = useRef<HTMLFormElement>(null);
  const submissionInFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [captchaAttempted, setCaptchaAttempted] = useState(false);
  /* Which identifier the customer is registering with — exactly one is shown
     and required; the other is cleared so stale values never validate. */
  const [identifierMode, setIdentifierMode] = useState<"email" | "phone">("email");

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isValid, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: "",
      email: "",
      phone: "",
      password: "",
      confirmPassword: "",
      acceptedTerms: false,
    },
    mode: "all",
  });

  const password = watch("password");

  const switchIdentifierMode = (next: "email" | "phone") => {
    if (next === identifierMode) return;
    setIdentifierMode(next);
    setValue(next === "email" ? "phone" : "email", "", { shouldDirty: true });
    clearErrors(["email", "phone"]);
    feedback.clear();
  };

  /* The schema reports "provide an email or phone" on the email field; when
     the phone tab is active that field is hidden, so mirror the message onto
     the visible identifier field instead of leaving the form silently invalid. */
  useEffect(() => {
    if (identifierMode !== "phone") return;
    const emailError = errors.email;
    if (emailError && !errors.phone) {
      setError("phone", { type: emailError.type, message: emailError.message });
      clearErrors("email");
    }
  }, [errors, identifierMode, setError, clearErrors]);

  const onSubmit = async (values: RegisterValues) => {
    if (submissionInFlight.current) return;
    let consumed = captcha.consumeToken();
    if (!consumed) {
      consumed = consumeFormTurnstileToken(formRef.current);
    }
    if (!consumed && !captchaBypassed) { setCaptchaAttempted(true); return; }
    const turnstileToken = consumed || undefined;
    submissionInFlight.current = true;
    feedback.clear();
    setPending(true);

    try {
      /* Create the durable account and token; never create a session implicitly. */
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.fullName,
          /* The inactive identifier was cleared on tab switch — at most one
             is sent, and the API requires at least one. */
          email: values.email || undefined,
          phone: values.phone || undefined,
          password: values.password,
          confirmPassword: values.confirmPassword,
          acceptedTerms: values.acceptedTerms,
          [TURNSTILE_RESPONSE_FIELD]: turnstileToken,
          turnstileToken,
        }),
      });

      const payload: {
        code?: unknown;
        fieldErrors?: Record<string, unknown>;
        data?: { redirectTo?: unknown } | null;
      } = await response.json();

      if (!response.ok) {
        const code: AuthErrorCode = isAuthErrorCode(payload.code) ? payload.code : "SERVER_ERROR";
        const fields = { name: "fullName", email: "email", phone: "phone", password: "password", confirmPassword: "confirmPassword", acceptedTerms: "acceptedTerms" } as const;
        let focus = true;
        for (const [apiField, formField] of Object.entries(fields)) {
          const fieldCode = payload.fieldErrors?.[apiField];
          if (isAuthErrorCode(fieldCode)) {
            setError(formField, { type: "server", message: authErrorMessage(fieldCode) }, { shouldFocus: focus });
            focus = false;
          }
        }
        feedback.show(code);
        return;
      }

      queueAuthSuccess(identifierMode === "phone" ? "PHONE_ACCOUNT_CREATED" : "ACCOUNT_CREATED");
      // Customer sign-in requires verification. The server picks the right
      // pending page for the identifier it actually stored (email link vs
      // phone OTP) — including the generic duplicate response, which points
      // at the same page for this mode.
      const redirectTo =
        typeof payload.data?.redirectTo === "string"
          ? payload.data.redirectTo
          : "/auth/verify-email-pending";
      window.location.assign(redirectTo);
    } catch {
      feedback.show("SERVER_ERROR");
    } finally {
      submissionInFlight.current = false;
      captcha.reset();
      setPending(false);
    }
  };

  return (
    <>
      <title>Create Account | MUKRA</title>
      <meta
        name="description"
        content="Join MUKRA for early access to new kids fashion drops, size help and order tracking."
      />

      <AuthCard>
        <header className="text-center">
          <h1 className="text-3xl font-bold tracking-tight">Create Account ✨</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Join the Mukra family
          </p>
        </header>

        <form ref={formRef} onChangeCapture={() => {
          feedback.clear();
          for (const field of Object.keys(errors) as (keyof RegisterValues)[]) {
            if (errors[field]?.type === "server") clearErrors(field);
          }
        }} onKeyDownCapture={(event) => {
          // A disabled submit button can suppress the browser's implicit Enter submission.
          if (event.key === "Enter" && event.target instanceof HTMLInputElement && !captcha.token && !captchaBypassed && !pending) {
            setCaptchaAttempted(true);
          }
        }} onSubmitCapture={() => {
          // Also guide keyboard/programmatic submissions when other fields are invalid.
          if (!captcha.token && !captchaBypassed && !pending) setCaptchaAttempted(true);
        }} onSubmit={handleSubmit(onSubmit)} className="mt-7 flex flex-col gap-5" noValidate>
          <AuthFeedback message={feedback.message} warning={feedback.warning} onDismiss={feedback.clear} />
          {/* Full name */}
          <div className="flex flex-col gap-2">
            <label htmlFor="register-name" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Full Name
            </label>
            <div className="relative">
              <User aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="register-name"
                aria-describedby={errors.fullName ? "register-name-error" : undefined}
                autoComplete="name"
                placeholder="Alex Parker"
                aria-invalid={Boolean(errors.fullName)}
                className={FIELD_CLASS}
                {...register("fullName")}
              />
            </div>
            {errors.fullName && (
              <p id="register-name-error" role="alert" className="text-xs text-rose">
                {errors.fullName.message}
              </p>
            )}
          </div>

          {/* Identifier: Email OR Phone number — exactly one */}
          <div className="flex flex-col gap-2">
            <span id="register-identifier-label" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Sign up with
            </span>
            <div role="tablist" aria-labelledby="register-identifier-label" className="grid grid-cols-2 gap-1 rounded-full border border-glass-border bg-glass p-1">
              {([["email", "Email"], ["phone", "Phone number"]] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={identifierMode === mode}
                  onClick={() => switchIdentifierMode(mode)}
                  className={`rounded-full px-3 py-2 text-xs font-semibold uppercase tracking-widest transition-colors duration-300 ${
                    identifierMode === mode
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Email */}
          {identifierMode === "email" && (
          <div className="flex flex-col gap-2">
            <label htmlFor="register-email" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Email
            </label>
            <div className="relative">
              <Mail aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="register-email"
                aria-describedby={errors.email ? "register-email-error" : undefined}
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                aria-invalid={Boolean(errors.email)}
                className={FIELD_CLASS}
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p id="register-email-error" role="alert" className="text-xs text-rose">
                {errors.email.message}
              </p>
            )}
          </div>
          )}

          {/* Phone */}
          {identifierMode === "phone" && (
          <div className="flex flex-col gap-2">
            <label htmlFor="register-phone" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Phone Number
            </label>
            <div className="relative">
              <Phone aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="register-phone"
                aria-describedby={errors.phone ? "register-phone-error" : undefined}
                type="tel"
                autoComplete="tel"
                placeholder="+880 1700 000000"
                aria-invalid={Boolean(errors.phone)}
                className={FIELD_CLASS}
                {...register("phone")}
              />
            </div>
            {errors.phone && (
              <p id="register-phone-error" role="alert" className="text-xs text-rose">
                {errors.phone.message}
              </p>
            )}
          </div>
          )}

          {/* Password */}
          <div className="flex flex-col gap-2">
            <label htmlFor="register-password" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Password
            </label>
            <PasswordInput
              id="register-password"
              aria-describedby={errors.password ? "register-password-error" : undefined}
              autoComplete="new-password"
              placeholder="••••••••"
              invalid={Boolean(errors.password)}
              {...register("password")}
            />
            <PasswordStrength value={password ?? ""} className="mt-1" />
            {errors.password && (
              <p id="register-password-error" role="alert" className="text-xs text-rose">
                {errors.password.message}
              </p>
            )}
          </div>

          {/* Confirm password */}
          <div className="flex flex-col gap-2">
            <label htmlFor="register-confirm" className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Confirm Password
            </label>
            <PasswordInput
              id="register-confirm"
              aria-describedby={errors.confirmPassword ? "register-confirm-error" : undefined}
              autoComplete="new-password"
              placeholder="••••••••"
              invalid={Boolean(errors.confirmPassword)}
              {...register("confirmPassword")}
            />
            {errors.confirmPassword && (
              <p id="register-confirm-error" role="alert" className="text-xs text-rose">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>

          {/* Terms */}
          <div className="flex flex-col gap-2">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-muted-foreground">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-glass-border bg-[#1A1A1A] accent-[var(--primary)]"
                {...register("acceptedTerms")}
              />
              <span>
                I agree to the{" "}
                <Link href="/terms" className="text-primary underline-offset-4 hover:underline">
                  Terms
                </Link>{" "}
                &amp;{" "}
                <Link href="/privacy" className="text-primary underline-offset-4 hover:underline">
                  Privacy Policy
                </Link>
              </span>
            </label>
            {errors.acceptedTerms && (
              <p role="alert" className="text-xs text-rose">
                {errors.acceptedTerms.message}
              </p>
            )}
          </div>

          {/* Keep the visible captcha area immediately above the submit button. */}
          <section aria-label="Captcha verification" className="flex flex-col gap-2">
            {captchaBypassed ? (
              <CaptchaBypassNotice />
            ) : (
              <TurnstileCaptcha
                key={captcha.generation}
                action="register"
                onVerify={(token) => {
                  captcha.onVerify(token);
                  if (token.trim()) setCaptchaAttempted(false);
                }}
                onError={captcha.onError}
              />
            )}
            {/* The widget card carries the standing instruction; this line only
                surfaces attempt feedback so the two never stack redundant copy. */}
            <p
              id="register-captcha-guidance"
              role={!captchaBypassed && captchaAttempted && !captcha.token && !pending ? "alert" : "status"}
              className={`min-h-5 text-xs leading-5 ${!captchaBypassed && captchaAttempted && !captcha.token && !pending ? "text-rose" : "text-muted-foreground"}`}
            >
              {captchaBypassed
                ? ""
                : pending
                  ? "Creating your account…"
                  : captcha.token
                    ? ""
                    : captchaAttempted
                      ? "Please complete the captcha verification."
                      : ""}
            </p>
          </section>

          <Button
            type="submit"
            disabled={pending || isSubmitting || !isValid || (!captchaBypassed && !captcha.token)}
            aria-busy={pending || isSubmitting}
            aria-describedby="register-captcha-guidance"
            className="h-13 w-full gap-2 rounded-full bg-primary text-sm font-semibold tracking-[0.16em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_40px_-8px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:hover:scale-[1.01]"
          >
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Creating account…
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                Create Account
              </>
            )}
          </Button>
        </form>

        <div className="my-6 flex items-center gap-4">
          <Separator className="flex-1 bg-glass-border" />
          <span className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
            or continue with
          </span>
          <Separator className="flex-1 bg-glass-border" />
        </div>

        <SocialButtons />

        <p className="mt-7 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 transition-colors duration-300 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Sign In
          </Link>
        </p>
      </AuthCard>
    </>
  );
}
