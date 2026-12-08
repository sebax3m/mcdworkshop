/* eslint-disable @typescript-eslint/no-explicit-any */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bike as BikeIcon, Clock, FileText, Package, Phone, User as UserIcon, Wrench, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_META, fullBike } from "@/lib/format";
import { displayCustomerName } from "@/lib/display";
import { getPhotoDisplayUrl } from "@/lib/photos";

function hm(mins: number) {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

/** Right-docked job summary; the list behind it stays visible and usable. */
export function JobDetailsPanel({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["job-details-panel", jobId],
    queryFn: async () => {
      const db = supabase as any;
      const [{ data: job }, { data: booking }, { data: entries }] = await Promise.all([
        db
          .from("jobs")
          .select("id, job_number, title, status, description, complaint, customers(first_name,last_name,phone), motorcycles(year,make,model,rego,photos)")
          .eq("id", jobId)
          .single(),
        db.from("bookings").select("id, service_type, service_type_other, instructions, notes, arrival_photos").eq("job_id", jobId).limit(1).maybeSingle(),
        db.from("time_entries").select("minutes, started_at, ended_at").eq("job_id", jobId),
      ]);
      let parts: any[] = [];
      if (booking?.id) {
        const { data: p } = await db.from("booking_parts").select("id, description, status").eq("booking_id", booking.id).order("sort_order");
        parts = p ?? [];
      }
      const minutes = (entries ?? []).reduce((s: number, e: any) => s + (e.ended_at ? Number(e.minutes || 0) : 0), 0);
      const photoPath: string | undefined =
        (Array.isArray(job?.motorcycles?.photos) && job.motorcycles.photos[0]) ||
        (Array.isArray(booking?.arrival_photos) && booking.arrival_photos[0]) ||
        undefined;
      let photo: string | null = null;
      if (photoPath) {
        try {
          photo = await getPhotoDisplayUrl(photoPath);
        } catch {
          photo = null;
        }
      }
      // No workshop photo yet: fall back to the Garage Library picture of this model.
      if (!photo && job?.motorcycles?.make && job?.motorcycles?.model) {
        try {
          const { data: matched } = await db.rpc("garage_match_model", {
            p_make: job.motorcycles.make,
            p_model: job.motorcycles.model,
            p_year: job.motorcycles.year ? Number(job.motorcycles.year) : null,
          });
          if (matched) {
            const { data: lib } = await db
              .from("bike_library_models")
              .select("photo_url")
              .eq("id", matched)
              .maybeSingle();
            if (lib?.photo_url) photo = lib.photo_url;
          }
        } catch {
          /* a library photo is a nicety, never a blocker */
        }
      }
      return { job, booking, parts, minutes, photo };
    },
  });

  const job = data?.job;
  const meta = job ? STATUS_META[job.status] : null;
  const service = data?.booking ? data.booking.service_type_other || data.booking.service_type : null;
  const instructions = data?.booking?.instructions || job?.complaint || job?.description;

  return (
    <aside
      aria-label="Job details"
      className="fixed right-0 top-[80px] z-40 flex h-[calc(100vh-80px)] w-full max-w-[460px] flex-col border-l border-border bg-card shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="text-[0.625rem] font-bold uppercase tracking-[0.25em] text-muted-foreground">Job details</div>
        <button onClick={onClose} aria-label="Close job details" className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      {isLoading || !job ? (
        <div className="p-6 text-sm text-muted-foreground">Loading…</div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="aspect-[16/10] overflow-hidden rounded-xl border border-border bg-muted">
            {data?.photo ? (
              <img src={data.photo} alt={job.motorcycles ? fullBike(job.motorcycles) : "Motorcycle"} className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full place-items-center text-muted-foreground">
                <BikeIcon className="h-12 w-12 opacity-40" />
              </div>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {job.motorcycles?.rego && (
                <span className="rounded border border-foreground/40 bg-foreground px-1.5 py-0.5 font-mono text-xs font-bold text-background">{job.motorcycles.rego}</span>
              )}
              {meta && (
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wider ${meta.cls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                  {meta.label}
                </span>
              )}
            </div>
            <h2 className="mt-2 font-display text-xl font-bold leading-tight">
              Job #{job.job_number} — {job.motorcycles ? fullBike(job.motorcycles) : job.title}
            </h2>
            <div className="text-sm text-muted-foreground">{job.title}</div>
          </div>
          {service && (
            <div className="flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2.5 font-display font-bold">
              <Wrench className="h-4 w-4 text-primary" /> {service}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><UserIcon className="h-3.5 w-3.5" /> Customer</div>
              <div className="mt-1 truncate font-semibold">{displayCustomerName(job.customers)}</div>
              {job.customers?.phone && (
                <a href={`tel:${job.customers.phone}`} className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Phone className="h-3 w-3" />{job.customers.phone}</a>
              )}
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" /> Logged</div>
              <div className="mt-1 font-display text-lg font-bold tabular-nums">{hm(data?.minutes ?? 0)}</div>
            </div>
          </div>
          {instructions && (
            <div className="rounded-lg border border-border p-3">
              <div className="text-xs text-muted-foreground">Instructions</div>
              <p className="mt-1 line-clamp-5 whitespace-pre-wrap text-sm">{instructions}</p>
            </div>
          )}
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Package className="h-3.5 w-3.5" /> Parts</div>
            {data?.parts.length ? (
              <ul className="mt-2 space-y-1.5 text-sm">
                {data.parts.map((p: any) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{p.description}</span>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.625rem] font-semibold uppercase">{String(p.status).replace(/_/g, " ")}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-1 text-sm text-muted-foreground">No parts</div>
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 border-t border-border p-4">
        <Link to="/jobs/$jobId" params={{ jobId }} className="inline-flex items-center justify-center gap-1.5 rounded-lg red-surface px-3 py-2.5 text-sm font-semibold">
          <Wrench className="h-4 w-4" /> Open Job Card
        </Link>
        <Link to="/jobs/$jobId/invoice-draft" params={{ jobId }} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2.5 text-sm font-semibold hover:border-primary/40">
          <FileText className="h-4 w-4" /> Invoice
        </Link>
      </div>
    </aside>
  );
}
