import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Check, Package, Pencil, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PartEditDialog } from "@/components/parts/PartEditDialog";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { calendarPartsWatch, newCalendarPartOrder, type WatchBooking, type WatchItem } from "@/lib/calendar-parts-watch";
import { statusPatch, useInvalidateParts, setPartsRequired } from "@/lib/parts-orders";

type BookingPart = Database["public"]["Tables"]["booking_parts"]["Row"];
const pendingOrder = (status: string) => ["needs_ordering", "quote_requested", "backordered"].includes(status);

export function BookingPartsDialog({ booking, onClose }: { booking: WatchBooking; onClose: () => void }) {
  const invalidate = useInvalidateParts();
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<BookingPart | "new" | null>(null);
  const partsQ = useQuery({
    queryKey: ["booking-parts", booking.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_parts").select("*").eq("booking_id", booking.id).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const requirementsQ = useQuery({
    queryKey: ["booking-part-requirements", booking.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_part_requirements").select("id, booking_id, description, status, booking_part_id").eq("booking_id", booking.id);
      if (error) throw error;
      return data ?? [];
    },
  });
  const parts = partsQ.data ?? [];
  const suggestions = calendarPartsWatch([booking], new Map([[booking.id, parts]]), requirementsQ.data ?? []).filter((item) => item.status === "suggested");
  const loading = partsQ.isPending || requirementsQ.isPending;
  const error = partsQ.error || requirementsQ.error;

  async function saveSuggested(item: WatchItem, ordered: boolean) {
    if (busy) return;
    setBusy(item.description);
    try {
      // Re-read before inserting, including cancelled/received rows, to avoid repeated orders.
      const { data: existing, error: readError } = await supabase.from("booking_parts").select("*").eq("booking_id", booking.id).ilike("description", item.description);
      if (readError) throw readError;
      let part = existing?.[0];
      if (!part) {
        const { data, error: insertError } = await supabase.from("booking_parts").insert(newCalendarPartOrder(booking.id, item.description, ordered)).select("*").single();
        if (insertError) throw insertError;
        part = data;
      } else if (ordered && pendingOrder(part.status)) {
        const { error: updateError } = await supabase.from("booking_parts").update(statusPatch(part, "ordered")).eq("id", part.id).eq("booking_id", booking.id);
        if (updateError) throw updateError;
      }
      if (item.requirement) {
        const { error: linkError } = await supabase.from("booking_part_requirements").update({ booking_part_id: part.id, status: "to_order" }).eq("id", item.requirement.id).eq("booking_id", booking.id);
        if (linkError) throw linkError;
      }
      await setPartsRequired(booking.id, true);
      toast.success(ordered ? "Part marked as ordered" : "Part added to Parts Orders");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save part");
    } finally {
      invalidate();
      await partsQ.refetch();
      await requirementsQ.refetch();
      setBusy(null);
    }
  }

  async function markOrdered(part: BookingPart) {
    if (busy) return;
    setBusy(part.id);
    try {
      const { error: updateError } = await supabase.from("booking_parts").update(statusPatch(part, "ordered")).eq("id", part.id).eq("booking_id", booking.id);
      if (updateError) throw updateError;
      toast.success("Part marked as ordered");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update part");
    } finally {
      invalidate();
      await partsQ.refetch();
      setBusy(null);
    }
  }

  const bike = booking.motorcycles;
  const customer = booking.customers;
  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-lg">
          <DialogHeader className="pr-5">
            <DialogTitle className="flex items-center gap-2"><Package className="h-5 w-5 text-service-red" /> Book-in parts</DialogTitle>
            <DialogDescription>{[bike?.make, bike?.model, bike?.rego].filter(Boolean).join(" · ")}<br />{[customer?.first_name, customer?.last_name, booking.scheduled_date].filter(Boolean).join(" · ")}</DialogDescription>
          </DialogHeader>
          {error ? <div className="text-sm text-destructive">Could not load parts. <Button variant="link" onClick={() => { void partsQ.refetch(); void requirementsQ.refetch(); }}>Retry</Button></div> : loading ? <p className="text-sm text-muted-foreground">Loading parts…</p> : (
            <div className="space-y-5">
              {suggestions.length > 0 && (
                <section>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-service-gold" /> Potential parts</h3>
                  <div className="divide-y divide-border">
                    {suggestions.map((item) => (
                      <div key={item.requirement?.id ?? item.description} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <span className="text-sm font-semibold">{item.description}</span>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" disabled={busy !== null} onClick={() => void saveSuggested(item, false)}><Plus /> To order</Button>
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void saveSuggested(item, true)}><Check /> Already ordered</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <section>
                <h3 className="mb-2 text-sm font-semibold">Parts for this book-in</h3>
                {parts.filter((part) => part.status !== "cancelled").length === 0 ? <p className="text-sm text-muted-foreground">No parts listed yet.</p> : (
                  <div className="divide-y divide-border">
                    {parts.filter((part) => part.status !== "cancelled").map((part) => (
                      <div key={part.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-semibold">{part.description}</div>
                          <div className="text-xs text-muted-foreground">{[`Qty ${part.qty_required}`, part.supplier, part.ordered_at && `Ordered ${part.ordered_at}`, part.eta && `ETA ${part.eta}`].filter(Boolean).join(" · ")}</div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded border px-2 py-1 text-xs capitalize ${pendingOrder(part.status) ? "border-service-red/40 text-service-red" : "border-status-ready/40 text-status-ready"}`}>{part.status.replaceAll("_", " ")}</span>
                          {pendingOrder(part.status) && <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void markOrdered(part)}><Check /> Mark ordered</Button>}
                          <Button size="icon-sm" variant="outline" disabled={busy !== null} onClick={() => setEdit(part)} aria-label={`Edit ${part.description}`} title="Edit part"><Pencil /></Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setEdit("new")}><Plus /> Add part</Button>
            <Button asChild variant="ghost" size="sm"><Link to="/parts-orders" search={{ bookingId: booking.id }}>Parts Orders <ArrowUpRight /></Link></Button>
          </div>
        </DialogContent>
      </Dialog>
      {edit !== null && <PartEditDialog open onOpenChange={(open) => { if (!open) setEdit(null); }} bookingId={booking.id} part={edit === "new" ? null : edit} bikeMake={bike?.make ?? null} bikeModel={bike?.model ?? null} />}
    </>
  );
}