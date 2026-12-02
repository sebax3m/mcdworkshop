import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import { ArrowUpRight, Package, Plus, Sparkles, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useForeground } from "@/hooks/use-foreground";
import { useBookingPartsIndex, useInvalidateParts, setPartsRequired } from "@/lib/parts-orders";
import { calendarPartsWatch, type WatchBooking, type WatchItem } from "@/lib/calendar-parts-watch";

type Filter = "all" | "suggested" | "to_order" | "waiting";
const isToOrder = (item: WatchItem) => ["needs_ordering", "quote_requested", "identify", "backordered"].includes(item.status);

export function BookInsInfoBar({ bookings, onOpenBooking }: { bookings: WatchBooking[]; onOpenBooking: (booking: WatchBooking) => void }) {
  const index = useBookingPartsIndex();
  const foreground = useForeground();
  const ids = bookings.map((b) => b.id).sort();
  const requirements = useQuery({
    queryKey: ["booking-part-requirements", "calendar", ids],
    enabled: foreground && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_part_requirements")
        .select("id, booking_id, description, status, booking_part_id").in("booking_id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const invalidate = useInvalidateParts();
  const [filter, setFilter] = useState<Filter>("all");
  const [saving, setSaving] = useState<string | null>(null);
  const items = calendarPartsWatch(bookings, index.data ?? new Map(), requirements.data ?? []);
  const matchesFilter = (item: WatchItem, selected: Filter) => selected === "all" || (selected === "suggested" ? item.status === "suggested" : selected === "to_order" ? isToOrder(item) : item.status !== "suggested" && !isToOrder(item));
  const visible = items.filter((item) => matchesFilter(item, filter));
  const error = index.error || requirements.error;
  const loading = index.isPending || (ids.length > 0 && requirements.isPending);

  async function confirm(item: WatchItem) {
    if (saving) return;
    const key = `${item.booking.id}:${item.description}`;
    setSaving(key);
    try {
      // Check the latest saved rows too, so repeating a click does not create duplicates.
      const { data: existing, error: readError } = await supabase.from("booking_parts").select("id, description").eq("booking_id", item.booking.id);
      if (readError) throw readError;
      const found = existing?.find((p) => p.description.trim().toLowerCase() === item.description.trim().toLowerCase());
      let partId = found?.id;
      if (!partId) {
        const { data, error: insertError } = await supabase.from("booking_parts").insert({ booking_id: item.booking.id, description: item.description, qty_required: 1, status: "needs_ordering" }).select("id").single();
        if (insertError) throw insertError;
        partId = data.id;
      }
      if (item.requirement) {
        const { error: updateError } = await supabase.from("booking_part_requirements").update({ status: "to_order", booking_part_id: partId }).eq("id", item.requirement.id);
        if (updateError) throw updateError;
      }
      await setPartsRequired(item.booking.id, true);
      toast.success(`${item.description} added to Parts Orders`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add part");
    } finally {
      invalidate();
      setSaving(null);
    }
  }

  return (
    <section aria-label="Parts Watch" className="mt-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Package className="h-5 w-5 text-service-orange" />
          <h2 className="font-display text-lg font-bold">Parts Watch</h2>
          <span className="text-xs text-muted-foreground">This week · {new Set(items.map((item) => item.booking.id)).size} book-ins</span>
        </div>
        <Button asChild variant="outline" size="sm"><Link to="/parts-orders">Parts Orders <ArrowUpRight /></Link></Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label="Parts filters">
        {([["all", "All"], ["suggested", "Check / suggested"], ["to_order", "To order / issues"], ["waiting", "Awaiting arrival"]] as const).map(([key, label]) => (
          <Button key={key} size="sm" variant={filter === key ? "secondary" : "ghost"} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <span className="tabular-nums">{items.filter((item) => matchesFilter(item, key)).length}</span></Button>
        ))}
      </div>
      {error ? <div className="py-5 text-sm text-destructive">Could not load parts. <Button variant="link" onClick={() => { void index.refetch(); void requirements.refetch(); }}>Retry</Button></div> : loading ? <p className="py-5 text-sm text-muted-foreground">Loading parts…</p> : visible.length === 0 ? <p className="py-5 text-sm text-muted-foreground">{items.length ? "No parts in this category." : "No pending parts or suggestions for this week."}</p> : (
        <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-border">
          {visible.map((item) => {
            const key = `${item.booking.id}:${item.part?.id ?? item.requirement?.id ?? item.description}`;
            const bike = item.booking.motorcycles;
            const customer = item.booking.customers;
            const suggested = item.status === "suggested";
            const label = suggested ? "Check / suggested" : item.status === "identify" ? "To identify" : item.status.replaceAll("_", " ");
            return (
              <div key={key} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 py-3 sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
                <span className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">{item.booking.scheduled_date ? format(parseISO(item.booking.scheduled_date), "EEE d MMM") : "Unscheduled"}</span>
                <Button variant="link" className="h-auto min-w-0 flex-1 justify-start whitespace-normal p-0 text-left" onClick={() => onOpenBooking(item.booking)}>
                  <span className="min-w-0">
                    <span className="block font-semibold">{[bike?.make, bike?.model, bike?.rego].filter(Boolean).join(" · ") || "Book-in"}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{[customer?.first_name, customer?.last_name].filter(Boolean).join(" ")} · {item.description}</span>
                  </span>
                </Button>
                <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-span-1">
                  <span className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs capitalize ${suggested ? "border-service-gold/40 bg-service-gold/10 text-service-gold" : isToOrder(item) ? "border-service-orange/40 bg-service-orange/10 text-service-orange" : "border-secondary/40 bg-secondary/10 text-foreground"}`}>
                    {suggested ? <Sparkles className="h-3 w-3" /> : isToOrder(item) ? <Package className="h-3 w-3" /> : <Truck className="h-3 w-3" />}{label}
                  </span>
                  {item.part?.supplier && <span className="text-xs text-muted-foreground">{item.part.supplier}</span>}
                  {item.part?.eta && <span className="text-xs text-muted-foreground">ETA {format(parseISO(item.part.eta), "d MMM")}</span>}
                  {suggested ? <Button size="sm" variant="outline" disabled={saving !== null} onClick={() => void confirm(item)} aria-label={`Add ${item.description} to order`}>{saving === `${item.booking.id}:${item.description}` ? "Adding…" : <><Plus /> To order</>}</Button> : <Button size="sm" variant="ghost" onClick={() => onOpenBooking(item.booking)}>Review <ArrowUpRight /></Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
