import { CalendarOff } from "lucide-react";

import { cn } from "@/lib/utils";

/** Marks a calendar day as a New Zealand public holiday (workshop closed). */
export function PublicHolidayBanner({ name, compact }: { name: string; compact?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 rounded-md border border-[color:var(--holiday)]/60 bg-[color:var(--holiday)]/15 font-bold uppercase tracking-wider text-[color:var(--holiday)]",
        compact ? "mt-1 px-1.5 py-0.5 text-[0.5625rem]" : "px-2 py-1.5 text-[0.6875rem]",
      )}
      title={`Public holiday: ${name}. Workshop closed`}
    >
      <CalendarOff className={cn("shrink-0", compact ? "h-2.5 w-2.5" : "h-3.5 w-3.5")} />
      {compact ? (
        <span className="min-w-0 truncate">{name}</span>
      ) : (
        <span className="min-w-0 leading-tight">
          <span className="block text-[0.5625rem] opacity-80">Public holiday</span>
          <span className="block normal-case tracking-normal text-[0.8125rem]">{name}</span>
        </span>
      )}
    </div>
  );
}
