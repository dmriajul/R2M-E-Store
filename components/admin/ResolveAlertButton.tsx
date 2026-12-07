"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { resolveSystemAlertAction } from "@/app/admin/alerts/actions";

interface ResolveAlertButtonProps {
  id: string;
  /** The occurrence the operator is looking at — resolving is conditional on it. */
  count: number;
  lastSeenAt: string;
}

/**
 * Marks one alert resolved. The action re-checks SUPER_ADMIN and only resolves
 * if no newer occurrence arrived since this page rendered. No polling: the list
 * refreshes once after a click.
 */
export function ResolveAlertButton({ id, count, lastSeenAt }: ResolveAlertButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);

  return (
    <button
      type="button"
      disabled={pending || done}
      onClick={() =>
        startTransition(async () => {
          const result = await resolveSystemAlertAction({ id, count, lastSeenAt });
          if (result.ok) {
            setDone(true);
            toast.success("Alert resolved");
          } else {
            toast.error(result.error);
          }
          router.refresh();
        })
      }
      className="inline-flex items-center gap-1.5 rounded-md border border-[#2A2A2A] px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
    >
      <CheckCircle2 aria-hidden className="size-3.5" />
      {pending ? "Resolving…" : done ? "Resolved" : "Resolve"}
    </button>
  );
}
