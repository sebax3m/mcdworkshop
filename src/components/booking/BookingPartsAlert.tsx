import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export function BookingPartsAlert({ parts, compact = false, onClick }: { parts: string[]; compact?: boolean; onClick?: (() => void) | undefined }) {
  if (!parts.length) return null;
  const content = <><CircleAlert className={compact ? "h-4 w-4" : "h-5 w-5"} strokeWidth={3} />{!compact && <span className="hidden text-[0.625rem] font-bold uppercase sm:inline">Parts to order</span>}</>;
  const className = compact ? "h-5 w-5 shrink-0 rounded-full bg-parts-alert p-0 text-background hover:bg-parts-alert/80" : "h-auto shrink-0 gap-1.5 rounded-md border border-parts-alert/70 bg-parts-alert/15 px-2 py-1 text-parts-alert hover:bg-parts-alert/25";
  if (onClick) return <Button type="button" variant="ghost" className={className} aria-label={`Parts to order: ${parts.join(", ")}`} title="View parts to order" onClick={(event) => { event.stopPropagation(); onClick(); }} onKeyDown={(event) => event.stopPropagation()}>{content}</Button>;
  return (
    <span
      role="img"
      aria-label={`Parts to order: ${parts.join(", ")}`}
      title={`Check parts before this book-in: ${parts.join(", ")}`}
      className={`inline-flex items-center justify-center ${className}`}
    >
      {content}
    </span>
  );
}