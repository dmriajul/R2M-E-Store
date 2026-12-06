"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Check, Copy, PackageCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import { cn, formatDeliveryDate, formatPrice } from "@/lib/utils";
import type { ManualWalletConfigKey, MerchantPaymentNumbers } from "@/lib/config";
import { PAYMENT_METHODS, isManualPayment } from "@/lib/payments";
import { CopyableValue } from "@/components/checkout/PaymentMethodPicker";
import { useCheckoutStore } from "@/store/useCheckoutStore";
import { usePrefersReducedMotion } from "@/hooks/useMediaQuery";
import { Confetti } from "@/components/checkout/Confetti";
import { OrderSummary } from "@/components/checkout/OrderSummary";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

export interface StepConfirmationProps {
  merchantNumbers?: MerchantPaymentNumbers;
}

/** Step 4 — order placed. Reads the immutable snapshot from the checkout store. */
export function StepConfirmation({ merchantNumbers }: StepConfirmationProps = {}) {
  const order = useCheckoutStore((state) => state.order);
  const reducedMotion = usePrefersReducedMotion();

  if (!order) return null;

  const payment = order.payment;
  const method = payment ? PAYMENT_METHODS[payment.method] : undefined;
  const wallet = payment ? isManualPayment(payment.method) : false;
  const displayNumbers =
    wallet && payment
      ? (merchantNumbers?.[payment.method as ManualWalletConfigKey] ?? method?.numbers ?? [])
      : [];

  // This is display state only, never proof of payment for the server. Do not
  // decode/render a receipt or treat an expired receipt on a placed order as unpaid.
  const evidenceSubmitted = wallet && Boolean(payment?.screenshotUrl);
  const needsTransfer = wallet && payment?.status === "UNPAID" && !evidenceSubmitted;
  const walletHeading = payment?.status === "PAID" ? "Payment verified"
    : payment?.status === "REFUNDED" ? "Payment refunded"
    : payment?.status === "FAILED" ? "Payment needs review"
    : evidenceSubmitted ? "Payment evidence submitted"
    : needsTransfer ? "Complete your payment" : "Payment awaiting review";
  const walletMessage = payment?.status === "PAID" ? "Your payment has been verified. Please do not send the payment again."
    : payment?.status === "REFUNDED" ? "Your payment is marked as refunded. Contact the shop if you need help."
    : payment?.status === "FAILED" ? "We could not verify the payment. Contact the shop before making another transfer."
    : evidenceSubmitted ? "Awaiting verification. Please do not send the payment again."
    : "Your payment status is pending. Contact the shop before making another transfer.";

  const paymentBadge = payment?.status === "PAID" ? "Paid"
    : payment?.status === "REFUNDED" ? "Refunded"
    : payment?.status === "FAILED" ? "Needs review"
    : wallet && !["UNPAID", "PENDING"].includes(payment?.status ?? "") ? "Awaiting review"
    : evidenceSubmitted || payment?.status === "PENDING" ? "Pending verification" : "Unpaid";

  /** Method-specific "what happens next" panel. */
  const paymentBlock = payment ? (
    <div className="glass-soft flex flex-col gap-4 rounded-2xl border border-glass-border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span aria-hidden>{method?.icon ?? "🚚"}</span>
          {wallet ? walletHeading : `Paying with ${method?.name ?? "Cash on Delivery"}`}
        </p>
        <span
          className={
            payment.status === "PAID"
              ? "rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] text-emerald-300 uppercase"
              : "rounded-full border border-amber-500/40 bg-amber-500/12 px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] text-amber-300 uppercase"
          }
        >
          {paymentBadge}
        </span>
      </div>

      {wallet ? (
        <>
          {needsTransfer ? (
            <>
              <p className="text-sm text-muted-foreground">
                Send <span className="font-semibold text-foreground">{formatPrice(order.totals.total)}</span>{" "}
                to {displayNumbers.length === 1 ? `the ${method?.name} number` : `any ${method?.name} number`} below, then quote the order number as your reference.
              </p>

              <div className={cn("grid gap-2", displayNumbers.length > 1 && "sm:grid-cols-2")}>
                {displayNumbers.map((number, index) => (
                  <CopyableValue
                    key={number}
                    label={
                      displayNumbers.length === 1
                        ? `${method?.name} merchant number`
                        : `${method?.name} number ${index + 1}`
                    }
                    value={number}
                    hint={index === 0 ? "Verified fastest" : undefined}
                  />
                ))}
              </div>

              <CopyableValue
                label="Payment reference"
                value={order.number}
                hint="Include this in the wallet's reference field"
              />

              <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                <li>⏱️ Usually verified within 1–2 hours (10am–10pm).</li>
                <li>🧾 We&apos;ll email you the moment it clears — then your parcel ships.</li>
                <li>❓Paid already? Reply to the confirmation email with your screenshot.</li>
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{walletMessage}</p>
          )}

          {(payment.transactionId || payment.senderNumber) && (
            <div className="grid gap-2 rounded-xl border border-glass-border bg-[#141414] px-4 py-3 text-xs sm:grid-cols-2">
              {payment.transactionId && (
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    Transaction ID
                  </p>
                  <p className="mt-0.5 font-mono text-foreground">{payment.transactionId}</p>
                </div>
              )}
              {payment.senderNumber && (
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    Sending from
                  </p>
                  <p className="mt-0.5 font-mono text-foreground">{payment.senderNumber}</p>
                </div>
              )}
            </div>
          )}

          {evidenceSubmitted && (
            <div className="flex items-center gap-3 rounded-xl border border-glass-border bg-[#141414] px-3 py-2">
              <p className="text-xs text-muted-foreground">
                Payment evidence submitted. In this shop, only authorized order staff can open the stored screenshot. ✅
              </p>
            </div>
          )}
        </>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
          <li>
            💵 Keep <span className="font-semibold text-foreground">exact change</span> ready for the
            courier — cash on delivery only.
          </li>
          <li>🚚 We&apos;ll call {order.email ? "the number on your order" : "you"} before delivery.</li>
          <li>🧾 You&apos;ll get a printed receipt with your parcel.</li>
        </ul>
      )}
    </div>
  ) : null;

  const copyOrderNumber = async () => {
    try {
      await navigator.clipboard.writeText(order.number);
      toast.success("Order number copied 📋");
    } catch {
      toast.error("Couldn't copy — please copy it manually");
    }
  };

  return (
    <div className="relative flex flex-col gap-8">
      <Confetti />

      {/* ---------- Success ---------- */}
      <div className="relative flex flex-col items-center text-center">
        <motion.span
          initial={{ scale: reducedMotion ? 1 : 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={
            reducedMotion
              ? { duration: 0.3 }
              : { type: "spring", stiffness: 300, damping: 14, mass: 0.8 }
          }
          className="grid size-20 place-items-center rounded-full border-2 border-emerald-500/50 bg-emerald-500/15 shadow-[0_0_50px_-12px_rgba(16,185,129,0.8)]"
        >
          <Check className="size-10 text-emerald-400" strokeWidth={3} aria-hidden />
        </motion.span>

        <motion.h2
          initial={{ opacity: 0, y: reducedMotion ? 0 : 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6 text-3xl font-bold tracking-tight sm:text-4xl"
        >
          Order Placed! 🎉
        </motion.h2>

        <motion.p
          initial={{ opacity: 0, y: reducedMotion ? 0 : 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="mt-2 max-w-md text-sm text-muted-foreground"
        >
          Thank you for shopping at Mukra!
          {order.email && (
            <>
              {" "}
              A confirmation is on its way to{" "}
              <span className="text-foreground">{order.email}</span>.
            </>
          )}
        </motion.p>
      </div>

      {/* ---------- Order meta ---------- */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="glass-soft flex items-center justify-between gap-3 rounded-2xl border border-glass-border px-5 py-4">
          <div>
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Order number
            </p>
            <p className="mt-1 font-mono text-lg font-semibold text-primary">
              {order.number}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={copyOrderNumber}
            aria-label="Copy order number"
            className="text-muted-foreground transition-colors duration-300 hover:text-primary"
          >
            <Copy className="size-4" />
          </Button>
        </div>

        <div className="glass-soft flex items-center gap-3 rounded-2xl border border-glass-border px-5 py-4">
          <Truck className="size-5 shrink-0 text-rose" aria-hidden />
          <div>
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Estimated delivery
            </p>
            <p className="mt-1 text-sm font-semibold">
              {formatDeliveryDate(order.estimatedDelivery)}
            </p>
            <p className="text-xs text-muted-foreground">
              Your little one&apos;s outfits will arrive by this date
            </p>
          </div>
        </div>
      </div>

      {paymentBlock}

      {/* ---------- Summary ---------- */}
      <OrderSummary items={order.items} showCoupon={false} />

      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <PackageCheck className="size-3.5 text-emerald-400" aria-hidden />
        {payment?.status === "PAID" ? "Total paid" : "Order total"}{" "}
        {formatPrice(order.totals.total)} · Packed in recycled materials ♻️
      </p>

      <Separator className="bg-glass-border" />

      {/* ---------- Next actions ---------- */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          asChild
          variant="outline"
          className="h-13 flex-1 rounded-full border-glass-border bg-glass text-xs font-semibold tracking-[0.16em] uppercase transition-colors duration-300 hover:border-primary/50 hover:text-primary"
        >
          <Link href="/dashboard/orders">Track Your Order</Link>
        </Button>

        <Button
          asChild
          className="group h-13 flex-1 gap-2 rounded-full bg-primary text-xs font-semibold tracking-[0.16em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_40px_-8px_rgba(212,175,55,0.95)] motion-safe:hover:scale-[1.02]"
        >
          <Link href="/shop">
            Continue Shopping
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
