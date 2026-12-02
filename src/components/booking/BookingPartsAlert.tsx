import { CircleAlert } from "lucide-react";

export function BookingPartsAlert({ parts, compact = false }: { parts: string[]; compact?: boolean }) {
  if (!parts.length) return null;
  return (
    <span
      role="img"
      aria-label={`Parts to order: ${parts.join(", ")}`}
      title={`Check parts before this book-in: ${parts.join(", ")}`}
      className={compact ? "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-service-gold text-background" : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-service-gold/60 bg-service-gold/15 px-2 py-1 text-service-gold"}
    >
      <CircleAlert className={compact ? "h-4 w-4" : "h-5 w-5"} strokeWidth={3} />
      {!compact && <span className="hidden text-[0.625rem] font-bold uppercase sm:inline">Parts to order</span>}
    </span>
  );
}