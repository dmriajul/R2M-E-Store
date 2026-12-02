"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Smartphone } from "lucide-react";
import { TurnstileCaptcha } from "@/components/TurnstileCaptcha";
import { CaptchaBypassNotice } from "@/components/auth/CaptchaBypassNotice";
import { useTurnstile } from "@/hooks/useTurnstile";
import {
  isTurnstileBypassed,
  TURNSTILE_ERROR,
  TURNSTILE_RESPONSE_FIELD,
} from "@/lib/turnstile-shared";
import { authErrorMessage, isAuthErrorCode } from "@/lib/auth-messages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Mirrors PHONE_OTP_RESEND_COOLDOWN_MS — the server enforces it too. */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Phone OTP entry: resend (Turnstile-protected, cooldown-aware) and verify.
 *
 * Both endpoints answer generically — this form never learns whether a
 * number belongs to an existing account; it only relays the server's fixed
 * public copy. A verified phone unlocks password sign-in; nothing here can
 * mark a number verified except a successful code check.
 */
export function VerifyPhoneForm() {
  const captcha = useTurnstile();
  /* `next dev` only — production and test builds keep the real challenge. */
  const captchaBypassed = isTurnstileBypassed();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(true);
  const [pendingVerify, setPendingVerify] = useState(false);
  const [pendingSend, setPendingSend] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const startCooldown = () => {
    setCooldown(RESEND_COOLDOWN_SECONDS);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setCooldown((remaining) => {
        if (remaining <= 1 && timerRef.current) clearInterval(timerRef.current);
        return Math.max(0, remaining - 1);
      });
    }, 1000);
  };

  const showServerFailure = (code: unknown) => {
    const mapped = isAuthErrorCode(code) ? code : "SERVER_ERROR";
    setMessage(authErrorMessage(mapped));
    setMessageIsError(true);
  };

  const onSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingSend || cooldown > 0) return;
    const consumed = captcha.consumeToken();
    if (!consumed && !captchaBypassed) { setMessage(TURNSTILE_ERROR); setMessageIsError(true); return; }
    setPendingSend(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/phone/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          [TURNSTILE_RESPONSE_FIELD]: consumed || undefined,
          turnstileToken: consumed || undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { code?: unknown; success?: boolean }
        | null;
      if (!response.ok || !payload?.success) {
        showServerFailure(payload?.code);
      } else {
        /* Generic by design: same message whether or not an account exists. */
        setMessage("If this number has an account awaiting verification, a code is on its way.");
        setMessageIsError(false);
        startCooldown();
      }
    } catch {
      setMessage(authErrorMessage("SERVER_ERROR"));
      setMessageIsError(true);
    } finally {
      setPendingSend(false);
      captcha.reset();
    }
  };

  const onVerify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingVerify) return;
    setPendingVerify(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/phone/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { code?: unknown; success?: boolean }
        | null;
      if (!response.ok || !payload?.success) {
        showServerFailure(payload?.code);
        return;
      }
      toast.success("Phone verified!", { description: "You can now sign in with your phone number and password." });
      window.location.assign("/login");
    } catch {
      setMessage(authErrorMessage("SERVER_ERROR"));
      setMessageIsError(true);
    } finally {
      setPendingVerify(false);
    }
  };

  return (
    <div className="mt-7 flex flex-col gap-5 text-left">
      <form onSubmit={onSend} className="flex flex-col gap-3">
        <label
          htmlFor="verify-phone-number"
          className="text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          Phone Number
        </label>
        <Input
          id="verify-phone-number"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          required
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="+880 1700 000000"
          className="h-12 rounded-xl border-glass-border bg-[#1A1A1A]"
        />
        {captchaBypassed ? (
          <CaptchaBypassNotice />
        ) : (
          <TurnstileCaptcha
            key={captcha.generation}
            action="verify_phone"
            onVerify={captcha.onVerify}
            onError={captcha.onError}
          />
        )}
        <Button
          type="submit"
          disabled={pendingSend || cooldown > 0 || (!captchaBypassed && !captcha.token)}
          className="h-12 rounded-full"
        >
          {pendingSend ? (
            <>
              <Loader2 aria-hidden className="size-4 animate-spin" />
              Sending…
            </>
          ) : cooldown > 0 ? (
            `Resend in ${cooldown}s`
          ) : (
            <>
              <Smartphone aria-hidden className="size-4" />
              Send Code
            </>
          )}
        </Button>
      </form>

      <form onSubmit={onVerify} className="flex flex-col gap-3">
        <label
          htmlFor="verify-phone-code"
          className="text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          Verification Code
        </label>
        <Input
          id="verify-phone-code"
          type="text"
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          required
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          placeholder="123456"
          className="h-12 rounded-xl border-glass-border bg-[#1A1A1A] tracking-[0.5em] text-center"
        />
        <Button
          type="submit"
          disabled={pendingVerify || phone.trim().length < 7 || code.length !== 6}
          className="h-12 rounded-full"
        >
          {pendingVerify ? (
            <>
              <Loader2 aria-hidden className="size-4 animate-spin" />
              Verifying…
            </>
          ) : (
            <>
              <ShieldCheck aria-hidden className="size-4" />
              Verify Phone
            </>
          )}
        </Button>
      </form>

      {message && (
        <p
          role={messageIsError ? "alert" : "status"}
          className={`text-center text-xs leading-6 ${messageIsError ? "text-rose" : "text-muted-foreground"}`}
        >
          {message}
        </p>
      )}
      <p className="text-center text-xs leading-6 text-muted-foreground">
        Codes expire in 10 minutes. Wrong codes are limited to 5 attempts — request a new one if
        you run out.
      </p>
    </div>
  );
}
