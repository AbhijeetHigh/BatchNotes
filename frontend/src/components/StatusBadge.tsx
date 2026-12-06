import { AlertCircle, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { AI_STATUSES } from "@/lib/subjects";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const isVerified = status === AI_STATUSES.VERIFIED;
  const isCorrection = status === AI_STATUSES.CORRECTION_SUGGESTED;
  const isReview = status === AI_STATUSES.NEEDS_REVIEW;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        isVerified && "border-success/30 bg-success-soft text-success",
        isCorrection && "border-warning/30 bg-warning-soft text-warning",
        isReview && "border-danger/30 bg-danger-soft text-danger",
        !isVerified && !isCorrection && !isReview && "border-info/30 bg-info-soft text-info",
        className,
      )}
    >
      {isVerified && <CheckCircle2 className="size-3.5" aria-hidden="true" />}
      {isCorrection && <AlertCircle className="size-3.5" aria-hidden="true" />}
      {isReview && <ShieldAlert className="size-3.5" aria-hidden="true" />}
      {!isVerified && !isCorrection && !isReview && <Clock className="size-3.5" aria-hidden="true" />}
      <span>{status}</span>
    </span>
  );
}
