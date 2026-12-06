"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Check,
  ExternalLink,
  ImageOff,
  RefreshCw,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { formatMoney } from "@/lib/config";
import { adminPaymentEvidenceUrl } from "@/lib/payment-evidence";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguageStore } from "@/store/useLanguageStore";

export interface ScreenshotViewerProps {
  screenshotUrl?: string | null;
  transactionId?: string | null;
  senderNumber?: string | null;
  paymentMethod?: string;
  amount?: number;
  isOpen: boolean;
  onClose: () => void;
  orderNumber: string;
  onApprove?: () => void | Promise<void>;
  onReject?: () => void | Promise<void>;
  isVerifying?: boolean;
}

export function ScreenshotViewer({
  screenshotUrl,
  transactionId,
  senderNumber,
  paymentMethod,
  amount,
  isOpen,
  onClose,
  orderNumber,
  onApprove,
  onReject,
  isVerifying = false,
}: ScreenshotViewerProps) {
  const language = useLanguageStore((state) => state.language);
  const [isLoading, setIsLoading] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setImageFailed(false);
    setConfirmRejectOpen(false);
  }, [screenshotUrl, orderNumber, isOpen]);

  const handleApprove = async () => {
    if (!onApprove || inFlightRef.current || isVerifying) return;
    inFlightRef.current = true;
    setIsLoading(true);
    try {
      await onApprove();
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const executeReject = async () => {
    if (!onReject || inFlightRef.current || isVerifying) return;
    inFlightRef.current = true;
    setIsLoading(true);
    try {
      await onReject();
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const screenshotTitle = language === "bn" ? "পেমেন্ট স্ক্রিনশট" : "Payment Screenshot";
  const orderRefText = language === "bn" ? "অর্ডার রেফারেন্স" : "Order Reference";
  const methodText = language === "bn" ? "পেমেন্ট মেথড" : "Payment Method";
  const amountText = language === "bn" ? "পরিমাণ" : "Order Amount";
  const trxIdText = language === "bn" ? "ট্রানজ্যাকশন আইডি (TrxID)" : "Transaction ID (TrxID)";
  const senderText = language === "bn" ? "গ্রাহকের পাঠানোর নম্বর" : "Sender Number";
  const notRecordedText = language === "bn" ? "রেকর্ড নেই" : "Not recorded";
  const openOriginalText = language === "bn" ? "পূর্ণ আকারে খুলুন" : "Open full size";
  const closeText = language === "bn" ? "বন্ধ করুন" : "Close";
  const verifyPaymentText = language === "bn" ? "পেমেন্ট যাচাইকরণ" : "Verify Payment";
  const approveText = language === "bn" ? "অনুমোদন করুন" : "Approve";
  const rejectText = language === "bn" ? "প্রত্যাখ্যান করুন" : "Reject";
  const confirmRejectTitle =
    language === "bn" ? "এই পেমেন্টটি প্রত্যাখ্যান করবেন?" : "Reject this payment?";
  const confirmRejectDescription =
    language === "bn"
      ? "অর্ডারটি বাতিল হয়ে যাবে এবং পেমেন্ট স্ট্যাটাস ব্যর্থ হিসেবে চিহ্নিত হবে।"
      : "The order will be cancelled and marked as Rejected because the transfer could not be verified.";
  const confirmRejectButton =
    language === "bn" ? "পেমেন্ট প্রত্যাখ্যান করুন" : "Reject payment";
  const cancelLabel = language === "bn" ? "ফিরে যান" : "Cancel";
  const processingText = language === "bn" ? "প্রক্রিয়াকরণ..." : "Processing...";
  const noScreenshotText = language === "bn" ? "কোনো স্ক্রিনশট নেই" : "No screenshot available";
  const instructionsText =
    language === "bn"
      ? "দয়া করে স্ক্রিনশট, ট্রানজ্যাকশন আইডি (TrxID), পাঠানোর নম্বর এবং পরিমাণ যাচাই করুন।"
      : "Compare the customer's sender number, TrxID, amount, and screenshot against your wallet SMS receipt before approving.";

  const safeScreenshotUrl = adminPaymentEvidenceUrl(orderNumber, screenshotUrl);
  const canRenderImage = safeScreenshotUrl !== null && !imageFailed;
  const canOpenExternal = safeScreenshotUrl !== null;
  const busy = isLoading || isVerifying;

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && !busy && onClose()}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {busy ? (
                <>
                  <RefreshCw className={cn("size-5 animate-spin", busy && "text-primary")} />
                  {processingText}
                </>
              ) : (
                <>
                  <ZoomIn className="size-5 text-primary" />
                  {verifyPaymentText}
                </>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            {/* Order & wallet evidence summary */}
            <dl className="grid gap-2.5 rounded-xl border border-glass-border bg-[#141414] p-4 sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  {orderRefText}
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-primary">
                  {orderNumber}
                </dd>
              </div>

              {(paymentMethod || typeof amount === "number") && (
                <div>
                  <dt className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                    {paymentMethod && typeof amount === "number"
                      ? `${methodText} · ${amountText}`
                      : paymentMethod
                        ? methodText
                        : amountText}
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-foreground tabular-nums">
                    {[
                      paymentMethod,
                      typeof amount === "number" ? formatMoney(amount) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </dd>
                </div>
              )}

              <div>
                <dt className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  {trxIdText}
                </dt>
                <dd
                  className={cn(
                    "mt-0.5 text-sm",
                    transactionId
                      ? "font-mono font-semibold text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {transactionId || notRecordedText}
                </dd>
              </div>

              <div>
                <dt className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  {senderText}
                </dt>
                <dd
                  className={cn(
                    "mt-0.5 text-sm",
                    senderNumber
                      ? "font-mono font-medium text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {senderNumber || notRecordedText}
                </dd>
              </div>
            </dl>

            {/* Screenshot display */}
            {canRenderImage && safeScreenshotUrl ? (
              <div className="flex flex-col gap-2">
                <div className="relative overflow-hidden rounded-xl border border-glass-border bg-gray-900">
                  <Image
                    src={safeScreenshotUrl}
                    alt={`${screenshotTitle} — ${orderNumber}`}
                    width={800}
                    height={600}
                    unoptimized
                    onError={() => setImageFailed(true)}
                    className="mx-auto max-h-[400px] w-auto object-contain"
                  />
                  {busy && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-sm">
                      <div className="flex items-center gap-2 rounded-full bg-primary/20 px-4 py-2">
                        <RefreshCw className="size-4 animate-spin text-primary" />
                        <span className="text-sm font-medium text-primary">{processingText}</span>
                      </div>
                    </div>
                  )}
                </div>

                {canOpenExternal && (
                  <a
                    href={safeScreenshotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 self-end text-xs text-muted-foreground transition-colors hover:text-primary"
                  >
                    <ExternalLink aria-hidden className="size-3.5" />
                    {openOriginalText}
                  </a>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-glass-border bg-[#141414] py-12">
                <div className="rounded-full bg-glass-border p-4">
                  <ImageOff aria-hidden className="size-8 text-muted-foreground" />
                </div>
                <p className="mt-3 text-sm text-muted-foreground">{noScreenshotText}</p>
              </div>
            )}

            {/* Instructions */}
            <div className="rounded-xl border border-glass-border bg-glass p-4">
              <p className="text-sm text-muted-foreground">{instructionsText}</p>
            </div>

            {/* Actions */}
            {(onApprove || onReject) && (
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !onReject}
                  onClick={() => setConfirmRejectOpen(true)}
                  className="flex-1 border-rose-500/30 hover:border-rose-500/50 hover:bg-rose-500/10"
                >
                  <XCircle className="mr-2 size-4 text-rose" />
                  {rejectText}
                </Button>
                <Button
                  type="button"
                  disabled={busy || !onApprove}
                  onClick={() => void handleApprove()}
                  className="flex-1 bg-emerald-500 hover:bg-emerald-500/90"
                >
                  <Check className="mr-2 size-4 text-white" />
                  {approveText}
                </Button>
              </div>
            )}

            {/* Close button */}
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={onClose}
              className="w-full"
            >
              <X className="mr-2 size-4" />
              {closeText}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmRejectOpen}
        onOpenChange={(open) => !busy && setConfirmRejectOpen(open)}
        title={confirmRejectTitle}
        description={confirmRejectDescription}
        confirmLabel={confirmRejectButton}
        cancelLabel={cancelLabel}
        destructive
        onConfirm={() => {
          setConfirmRejectOpen(false);
          void executeReject();
        }}
      />
    </>
  );
}
