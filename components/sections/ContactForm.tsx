"use client";

import { useState, useTransition, type FormEvent } from "react";
import { ArrowRight, Send } from "lucide-react";
import { TurnstileCaptcha } from "@/components/TurnstileCaptcha";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTurnstile } from "@/hooks/useTurnstile";
import {
  isTurnstileBypassed,
  TURNSTILE_ERROR,
  TURNSTILE_RESPONSE_FIELD,
} from "@/lib/turnstile-shared";

const TOPICS = [
  "Sizing Help",
  "Order Tracking",
  "Return / Exchange",
  "Product Question",
  "Other",
] as const;

const SUCCESS_MESSAGE =
  "Thank you! We received your message and will reply within one working day.";

type FieldErrors = Partial<Record<"name" | "contact" | "message", string>>;

export function ContactForm() {
  const captcha = useTurnstile();
  const captchaBypassed = isTurnstileBypassed();

  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [topic, setTopic] = useState<(typeof TOPICS)[number]>("Sizing Help");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, startTransition] = useTransition();

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) next.name = "Please enter your name.";
    if (trimmedName.length > 80) next.name = "Name must be 80 characters or fewer.";

    const trimmedContact = contact.trim();
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedContact);
    const bdPhone = /^(?:\+?880)?(?:01[0-9]{9}|01[0-9]{2}\s?[0-9]{4}\s?[0-9]{4})$/.test(
      trimmedContact,
    );
    if (!trimmedContact) next.contact = "Please enter an email or phone number.";
    else if (!looksLikeEmail && !bdPhone)
      next.contact = "Enter a valid email or Bangladesh phone number.";

    const trimmedMessage = message.trim();
    if (trimmedMessage.length < 10)
      next.message = "Please write a message of at least 10 characters.";
    else if (trimmedMessage.length > 1500)
      next.message = "Message must be 1500 characters or fewer.";
    return next;
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccess("");
    setFormError("");
    const fieldErrors = validate();
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    const consumed = captcha.consumeToken();
    if (!consumed && !captchaBypassed) {
      setFormError(TURNSTILE_ERROR);
      return;
    }

    const payload = new FormData();
    payload.set("name", name.trim());
    payload.set("contact", contact.trim());
    payload.set("orderNumber", orderNumber.trim());
    payload.set("topic", topic);
    payload.set("message", message.trim());
    payload.set(TURNSTILE_RESPONSE_FIELD, consumed || "");

    startTransition(async () => {
      try {
        const response = await fetch("/api/contact", { method: "POST", body: payload });
        const data = (await response.json().catch(() => null)) as
          | { success?: boolean; error?: string; message?: string }
          | null;
        if (!response.ok || !data?.success) {
          setFormError(
            data?.error ?? "We could not send your message. Please try again.",
          );
          return;
        }
        setSuccess(data.message ?? SUCCESS_MESSAGE);
        setName("");
        setContact("");
        setOrderNumber("");
        setTopic("Sizing Help");
        setMessage("");
        setErrors({});
      } catch {
        setFormError(
          "We could not reach the server. Please check your connection and try again.",
        );
      } finally {
        captcha.reset();
      }
    });
  }

  if (success) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="glass-soft rounded-3xl p-8 text-center sm:p-10"
      >
        <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
          <ArrowRight className="size-7" aria-hidden />
        </span>
        <h3 className="theme-heading mt-5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Thank you!
        </h3>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
          {success}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {/* Honeypot: hidden from real users, bots fill it in. */}
      <div aria-hidden className="absolute left-[-9999px] top-[-9999px] h-0 w-0 overflow-hidden opacity-0">
        <label htmlFor="contact-company">Company</label>
        <input
          id="contact-company"
          name="company"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label
            htmlFor="contact-name"
            className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
          >
            Your name
          </label>
          <Input
            id="contact-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Parent name"
            aria-invalid={Boolean(errors.name) || undefined}
            className="h-12 rounded-xl border-glass-border bg-[#1A1A1A]"
          />
          {errors.name && (
            <p className="text-xs text-destructive" role="alert">
              {errors.name}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label
            htmlFor="contact-contact"
            className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
          >
            Email or phone
          </label>
          <Input
            id="contact-contact"
            name="contact"
            type="text"
            autoComplete="email"
            required
            maxLength={254}
            value={contact}
            onChange={(event) => setContact(event.target.value)}
            placeholder="you@example.com or 01700000000"
            aria-invalid={Boolean(errors.contact) || undefined}
            className="h-12 rounded-xl border-glass-border bg-[#1A1A1A]"
          />
          {errors.contact && (
            <p className="text-xs text-destructive" role="alert">
              {errors.contact}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor="contact-order"
          className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
        >
          Order number
          <span className="ml-1 font-normal normal-case tracking-normal text-muted-foreground/70">
            (optional)
          </span>
        </label>
        <Input
          id="contact-order"
          name="orderNumber"
          type="text"
          maxLength={40}
          value={orderNumber}
          onChange={(event) => setOrderNumber(event.target.value)}
          placeholder="Example: MUKRA-12345"
          className="h-12 rounded-xl border-glass-border bg-[#1A1A1A]"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor="contact-topic"
          className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
        >
          What is this about?
        </label>
        <div className="relative">
          <select
            id="contact-topic"
            name="topic"
            value={topic}
            onChange={(event) =>
              setTopic(event.target.value as (typeof TOPICS)[number])
            }
            className="h-12 w-full appearance-none rounded-xl border-glass-border bg-[#1A1A1A] px-3.5 pr-10 text-sm text-foreground outline-none transition-colors duration-300 focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/25"
          >
            {TOPICS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <ArrowRight
            aria-hidden
            className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 rotate-90 text-primary"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor="contact-message"
          className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
        >
          Your message
        </label>
        <textarea
          id="contact-message"
          name="message"
          required
          rows={5}
          maxLength={1500}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Tell us what you need help with..."
          aria-invalid={Boolean(errors.message) || undefined}
          className="w-full resize-y rounded-2xl border border-glass-border bg-black/30 px-3.5 py-3 text-sm text-foreground outline-none transition-colors duration-300 placeholder:text-muted-foreground focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/25"
        />
        <p className="text-right text-[11px] text-muted-foreground/70">
          {message.length} / 1500
        </p>
        {errors.message && (
          <p className="text-xs text-destructive" role="alert">
            {errors.message}
          </p>
        )}
      </div>

      {captchaBypassed ? null : (
        <TurnstileCaptcha
          key={captcha.generation}
          action="contact"
          onVerify={captcha.onVerify}
          onError={captcha.onError}
          theme="dark"
        />
      )}

      {formError && (
        <p
          role="alert"
          aria-live="polite"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm leading-6 text-destructive"
        >
          {formError}
        </p>
      )}

      <Button
        type="submit"
        variant="default"
        size="lg"
        disabled={pending || (!captchaBypassed && !captcha.token)}
        className="h-12 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto sm:px-8"
      >
        {pending ? "Sending..." : (
          <>
            <Send aria-hidden className="size-4" />
            Send message
          </>
        )}
      </Button>
      <p className="text-xs leading-6 text-muted-foreground">
        We reply within one working day. For your safety, never send your
        password or payment PIN.
      </p>
    </form>
  );
}
