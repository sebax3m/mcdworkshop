import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bike, Search, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { lookupRego } from "@/lib/rego-lookup.functions";
import { refreshContacts } from "@/lib/contacts-cache";
import { bikeDetailsDraft, bikeDetailsPatch, bookingBikeSnapshot, type BikeDetails } from "@/lib/book-in-bike-details";
import { toast } from "sonner";

type Props = {
  motorcycleId: string;
  bike: Record<string, unknown>;
  bookingId?: string;
  onSaved?: (patch: ReturnType<typeof bikeDetailsPatch>) => void;
};

export function MotorcycleDetailsEditor({ motorcycleId, bike, bookingId, onSaved }: Props) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState(() => bikeDetailsDraft(bike));
  const [saved, setSaved] = useState(() => bikeDetailsDraft(bike));
  const [busy, setBusy] = useState<"lookup" | "save" | null>(null);
  const request = useRef(0);
  const initial = JSON.stringify(bikeDetailsDraft(bike));
  useEffect(() => {
    const next = JSON.parse(initial) as BikeDetails;
    setDraft(next); setSaved(next); request.current += 1;
  }, [motorcycleId, initial]);
  useEffect(() => () => { request.current += 1; }, []);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  async function checkCarjam() {
    const plate = draft.rego.trim().toUpperCase().replace(/\s+/g, "");
    if (!plate) return;
    const id = ++request.current;
    setBusy("lookup");
    try {
      const result = await lookupRego({ data: { rego: plate } });
      if (id !== request.current) return;
      setDraft(current => {
        const next = { ...current, rego: plate };
        for (const key of ["make", "model", "year", "vin", "color", "wof_expiry", "rego_expiry"] as const) {
          if (result[key] !== null && result[key] !== undefined && result[key] !== "") next[key] = String(result[key]);
        }
        return next;
      });
      toast.success(result.source === "cache" ? "Loaded saved CarJam details — no new credit used" : "CarJam details loaded — 1 lookup credit used");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "CarJam lookup failed");
    } finally { setBusy(null); }
  }

  async function save() {
    setBusy("save");
    try {
      const patch = bikeDetailsPatch(draft);
      const { error } = await supabase.from("motorcycles").update(patch).eq("id", motorcycleId).select("id").single();
      if (error) throw error;
      if (bookingId) {
        const { error: bookingError } = await supabase.from("bookings").update(bookingBikeSnapshot(patch)).eq("id", bookingId).select("id").single();
        if (bookingError) throw bookingError;
      }
      const next = bikeDetailsDraft(patch);
      setDraft(next); setSaved(next);
      onSaved?.(patch);
      await refreshContacts(qc);
      toast.success("Motorcycle details saved");
    } catch (error) {
      toast.error(error && typeof error === "object" && "message" in error ? String(error.message) : "Could not save motorcycle details");
    } finally { setBusy(null); }
  }

  return (
    <section aria-label="Motorcycle details editor" className="space-y-3 border-t border-border pt-3">
      <div className="flex items-center gap-2 text-sm font-semibold"><Bike className="h-4 w-4 text-primary" /> Motorcycle details</div>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <Label htmlFor={`rego-${motorcycleId}`}>Rego</Label>
          <Input id={`rego-${motorcycleId}`} value={draft.rego} disabled={!!busy} placeholder="Rego (plate)" onChange={e => setDraft({ ...draft, rego: e.target.value.toUpperCase() })} />
        </div>
        <Button type="button" variant="outline" disabled={!!busy || !draft.rego.trim()} onClick={checkCarjam}><Search className="h-4 w-4" /> {busy === "lookup" ? "Checking…" : "Check CarJam"}</Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {([ ["make", "Make"], ["model", "Model"], ["year", "Year"], ["vin", "VIN / Chassis"], ["color", "Colour"], ["wof_expiry", "WOF expiry"], ["rego_expiry", "Rego expiry"]] as const).map(([key, label]) => (
          <div key={key} className="min-w-0 space-y-1">
            <Label htmlFor={`${key}-${motorcycleId}`}>{label}</Label>
            <Input id={`${key}-${motorcycleId}`} type={key.endsWith("expiry") ? "date" : "text"} inputMode={key === "year" ? "numeric" : "text"} value={draft[key]} disabled={!!busy} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="flex justify-end"><Button type="button" disabled={!!busy || !dirty} onClick={save}><Save className="h-4 w-4" /> {busy === "save" ? "Saving…" : "Save motorcycle"}</Button></div>
    </section>
  );
}