/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { categoryUnit, guessInventoryCategory } from "@/lib/inventory-categories";
import { detectServiceKind, tunePriceForMake, tunePartNumberForMake } from "@/lib/service-kinds";
import {
  ArrowLeft,
  Printer,
  Mail,
  FileDown,
  Pencil,
  Check,
  X,
  Plus,
  Trash2,
  BookOpen,
  Search,
  GripVertical,
  Wrench,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { fullBike } from "@/lib/format";
import logoAsset from "@/assets/motorcycle-doctors-logo.png.asset.json";
import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useTechnicians } from "@/hooks/use-active-technician";
import { InvoicePrintPreview } from "@/components/InvoicePrintPreview";
import { readCustomerNotes } from "@/components/job/CustomerNotesSection";
import { readWorkPerformed } from "@/components/job/WorkPerformedSection";
import { learnInventoryPrice } from "@/lib/inventory-price-sync";
import { learnPartNaming } from "@/lib/part-naming-sync";
import { partDisplay, derivePartNumber } from "@/lib/part-naming";
import { PaymentsCard, methodLabel } from "@/components/invoice/PaymentsCard";
import { creditNoteDetails, refundableAmount } from "@/lib/invoice-refunds";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

import { useServerFn } from "@tanstack/react-start";
import { sendInvoiceEmail } from "@/lib/invoice-email.functions";
import { COMPANY_EMAIL, invoiceEmailSchema, invoicePdfBase64, invoicePdfFilename } from "@/lib/invoice-email";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GST_RATE, displayedPrice, storedPrice, gstBreakdown, pricingNotice } from "@/lib/gst-pricing";
// Amounts on the invoice are GST-inclusive. The GST line shows the embedded portion.
const LABOUR_RATE = 130;
const FixedDocumentContext = createContext(false);

const money2 = (n: number) => Math.round(n * 100) / 100;
const clampPct = (n: number) => Math.max(0, Math.min(100, Number(n) || 0));

/* Single source of truth for invoice money.
   - snapshot.labour_discount_pct  → discount applied to the labour line
   - snapshot.invoice_discount_pct / invoice_discount_amount → discount off the final price */
function invoiceMoney(snapshot: any, labourGross: number, partsSum: number) {
  const labourDiscPct = clampPct(snapshot?.labour_discount_pct ?? 0);
  const labourNet = money2(Number(labourGross || 0) * (1 - labourDiscPct / 100));
  const parts = money2(Number(partsSum || 0));
  const subtotal = money2(labourNet + parts);
  const pct = clampPct(snapshot?.invoice_discount_pct ?? 0);
  const amt = Math.max(0, Number(snapshot?.invoice_discount_amount ?? 0) || 0);
  const discount = money2(pct > 0 ? (subtotal * pct) / 100 : Math.min(amt, Math.max(0, subtotal)));
  const total = money2(subtotal - discount);
  const gst = money2((total * GST_RATE) / (1 + GST_RATE));
  return { labourDiscPct, labourNet, parts, subtotal, discountPct: pct, discount, total, gst };
}

/** Small stable fingerprint of the job's tuning-related text. */
function tuningSig(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return String(h);
}

/* A tuning line stays recognisable even after staff reword it: we match the
   part number (DYNO / DYNOHD), the name, or the "custom tune" description. */
function isDynoLine(p: { name?: string | null; part_number?: string | null; supplier?: string | null }) {
  const pn = (p.part_number ?? "").toLowerCase();
  if (pn.startsWith("dyno")) return true;
  const name = (p.name ?? "").toLowerCase();
  if (name.startsWith("dyno")) return true;
  const text = `${name} ${(p.supplier ?? "").toLowerCase()}`;
  return text.includes("custom tune") || text.includes("dyno");
}


function EditableNumber({
  value,
  onCommit,
  prefix = "",
  suffix = "",
  decimals = 2,
  step = "0.01",
  trim = false,
  className = "",
  insurance = false,
}: {
  value: number;
  insurance?: boolean;
  onCommit: (n: number) => void | Promise<void>;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  step?: string;
  trim?: boolean;
  className?: string;
}) {
  const fixedDocument = useContext(FixedDocumentContext);
  const fmt = (n: number) => {
    const s = (insurance ? displayedPrice(n, true) : n).toFixed(decimals);
    return trim && s.includes(".") ? s.replace(/\.?0+$/, "") : s;
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fmt(value));
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) setDraft(fmt(value));
  }, [value, editing, decimals, insurance]);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  function commit() {
    setEditing(false);
    const n = Number(draft);
    const displayed = insurance ? displayedPrice(value, true) : value;
    if (!isNaN(n) && Math.abs(n - displayed) > 1e-6) onCommit(storedPrice(n, insurance));
  }

  if (fixedDocument) return <span className={`tabular-nums ${className}`}>{prefix}{fmt(value)}{suffix}</span>;
  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        step={step}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            setDraft(fmt(value));
            setEditing(false);
          }
        }}
        className={`w-24 rounded-md border border-primary/60 bg-background px-2 py-1 text-right tabular-nums outline-none ${className}`}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`group/edit relative inline-flex items-center justify-end rounded-md pl-5 pr-0 py-0.5 hover:bg-primary/10 hover:text-foreground transition-colors tabular-nums ${className}`}
      title="Click to edit"
    >
      <Pencil className="absolute left-0.5 h-3 w-3 opacity-0 group-hover/edit:opacity-60 no-print" />
      <span>
        {prefix}
        {fmt(value)}
        {suffix}
      </span>
    </button>
  );
}


function EditableText({
  value,
  onCommit,
  className = "",
  multiline = false,
  placeholder,
}: {
  value: string;
  onCommit: (v: string) => void | Promise<void>;
  className?: string;
  multiline?: boolean;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const fixedDocument = useContext(FixedDocumentContext);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);
  useEffect(() => {
    if (!editing) return;
    if (multiline) {
      const el = areaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
      }
    } else {
      inputRef.current?.select();
    }
  }, [editing, multiline]);

  function commit() {
    setEditing(false);
    const v = multiline ? draft.replace(/\s+$/, "") : draft.trim();
    if (v !== value) onCommit(v);
    else setDraft(value);
  }

  if (fixedDocument) return <span className={`${multiline ? "whitespace-pre-wrap" : ""} ${className}`}>{value || "—"}</span>;
  if (editing && multiline) {
    return (
      <textarea
        ref={areaRef}
        value={draft}
        rows={3}
        onChange={(e) => {
          setDraft(e.target.value);
          e.currentTarget.style.height = "auto";
          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            commit();
          }
        }}
        placeholder={placeholder}
        className="w-full min-h-24 resize-y rounded-md border border-primary/60 bg-background px-2 py-1 text-sm leading-relaxed outline-none"
      />
    );
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        placeholder={placeholder}
        className="w-full rounded-md border border-primary/60 bg-background px-2 py-0.5 text-sm outline-none"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`group/edit inline-flex items-start gap-1 text-left rounded-md px-1 -mx-1 hover:bg-primary/10 transition-colors ${
        multiline ? "w-full" : ""
      } ${className}`}
      title={multiline ? "Click to edit (Enter for new line, Esc to cancel)" : "Click to edit"}
    >
      <span className={multiline ? "whitespace-pre-wrap flex-1" : ""}>
        {value || <span className="opacity-50">{placeholder ?? "Add details…"}</span>}
      </span>
      <Pencil className="h-3 w-3 mt-1 opacity-0 group-hover/edit:opacity-60 no-print flex-none" />
    </button>
  );
}


export const Route = createFileRoute("/_authenticated/invoices/$invoiceId")({
  validateSearch: (s: Record<string, unknown>): { action?: "print" | "email" } =>
    s.action === "print" || s.action === "email" ? { action: s.action } : {},
  head: () => ({ meta: [
    { title: "Customer document | Motorcycle Doctors" },
    { name: "description", content: "View, download and manage your Motorcycle Doctors quote, workshop invoice or credit note." },
    { property: "og:title", content: "Customer document | Motorcycle Doctors" },
    { property: "og:description", content: "View, download and manage your Motorcycle Doctors quote, workshop invoice or credit note." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: InvoiceDetail,
});

function InvoiceDetail() {
  const { invoiceId } = Route.useParams();
  const { action } = Route.useSearch();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { isAdmin, user } = useCurrentUser();
  const { technicians } = useTechnicians();
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailPdf, setEmailPdf] = useState("");
  const [emailPdfError, setEmailPdfError] = useState("");
  const emailPreparation = useRef(0);
  const preparationId = emailPreparation.current;
  const sendEmail = useServerFn(sendInvoiceEmail);
  const emailMutation = useMutation({
    mutationFn: sendEmail,
    onSuccess: (result) => {
      if (!result.ok) { toast.error(result.error); return; }
      qc.invalidateQueries({ queryKey: ["invoice-email-history", invoiceId] });
      if ("warning" in result && result.warning) toast.warning(result.warning);
      toast.success(`Email sent from ${COMPANY_EMAIL}`);
      setEmailOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Email could not be sent."),
  });
  const [addingConsumables, setAddingConsumables] = useState(false);
  const emailHistory = useQuery({
    queryKey: ["invoice-email-history", invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase.from("invoice_email_sends")
        .select("id, recipient, subject, sent_at")
        .eq("invoice_id", invoiceId).eq("status", "sent")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60_000,
  });
  const [converting, setConverting] = useState(false);
  const [downloadOnOpen, setDownloadOnOpen] = useState(false);
  const consumablesPending = useRef(false);

  const invoice = useQuery({
    queryKey: ["invoice", invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoices")
        .select("*, customers(*), motorcycles(*), jobs(job_number, title, description, odometer, technician_id, assigned_tech_id, service_data)")
        .eq("id", invoiceId)
        .maybeSingle();
      if (error) throw error;
      if (data?.refund_of_invoice_id) {
        const frozen = data.snapshot as any;
        const details = creditNoteDetails(frozen ?? {}, data.customers, data.motorcycles);
        return { ...data,
          customers: details.customer as typeof data.customers,
          motorcycles: details.motorcycle as typeof data.motorcycles,
          jobs: details.job as typeof data.jobs,
        };
      }
      return data;
    },
  });

  // Recorded payments — shown at the bottom of the printed invoice.
  const invPayments = useQuery({
    queryKey: ["invoice-payments", invoiceId],
    queryFn: async () =>
      (
        await supabase
          .from("invoice_payments")
          .select("id, amount, method, paid_on, reference")
          .eq("invoice_id", invoiceId)
          .order("paid_on")
      ).data ?? [],
  });

  const invRefunds = useQuery({
    queryKey: ["invoice-refunds", invoiceId, Boolean(invoice.data?.refund_of_invoice_id)],
    queryFn: async () =>
      (
        await supabase
          .from("invoice_refunds")
          .select("id, amount, method, refunded_on, reference, reason, refund_invoice_id")
          .eq(invoice.data?.refund_of_invoice_id ? "refund_invoice_id" : "invoice_id", invoiceId)
          .order("refunded_on")
      ).data ?? [],
  });

  const parts = useQuery({
    queryKey: ["invoice-parts", invoiceId, invoice.data?.job_id],
    enabled: !!invoice.data?.job_id,
    queryFn: async () =>
      (
        await supabase
          .from("parts")
          .select("*")
          .eq("job_id", invoice.data!.job_id!)
          .order("sort_order")
          .order("created_at")
      ).data ?? [],
  });

  // Inventory library picker (re-used by snapshot lines AND job parts)
  const [libraryTarget, setLibraryTarget] = useState<
    { kind: "snapshot"; idx: number } | { kind: "part"; id: string } | null
  >(null);
  const [librarySearch, setLibrarySearch] = useState("");
  const library = useQuery({
    queryKey: ["inv-detail-library"],
    queryFn: async () =>
      (await supabase.from("inventory_items").select("*").order("name")).data ?? [],
  });

  const timeEntries = useQuery({
    queryKey: ["invoice-time", invoiceId, invoice.data?.job_id],
    enabled: !!invoice.data?.job_id,
    queryFn: async () =>
      // Dyno hours are tracking-only: tuning is a flat price, so exclude them
      // from the tracked labour hours shown/suggested on the invoice.
      (
        await supabase
          .from("time_entries")
          .select("minutes")
          .eq("job_id", invoice.data!.job_id!)
          .neq("work_type", "dyno")
      ).data ?? [],
  });

  // Learned labour/flat rates per service label (e.g. "Dyno" → 950)
  const learnedRates = useQuery({
    queryKey: ["labour-rate-defaults"],
    queryFn: async () =>
      (await supabase.from("labour_rate_defaults").select("service_type, rate")).data ?? [],
  });



  // Shop consumables are NOT auto-added — staff add them manually when needed.

  // Prevents a double insert of the tuning line while the first insert is in flight.
  const dynoGuard = useRef<string | null>(null);

  /* Tuning jobs always carry a "Dyno / Custom tune" line, priced by make:
     $1,200 Harley-Davidson, $900 for Japanese and everything else. */
  useEffect(() => {
    const jobId = invoice.data?.job_id;
    if (!jobId || !parts.data) return;
    const job = (invoice.data as any)?.jobs ?? {};
    const title = job.title as string | undefined;
    // Tuning can come from the job title, its description, or the Work Performed
    // sections added on the job card (e.g. a "Tuning" template).
    let performed = "";
    try {
      performed = JSON.stringify(job.service_data ?? {});
    } catch {
      performed = "";
    }
    const haystack = `${title ?? ""} ${job.description ?? ""} ${performed}`.toLowerCase();
    const isTuning =
      detectServiceKind(title) === "dyno" ||
      haystack.includes("tuning") ||
      haystack.includes("custom tune") ||
      haystack.includes("dyno");
    if (!isTuning) return;
    // A manually deleted Dyno line stays deleted only while the job card content
    // is unchanged; updating the job card re-adds the tuning line.
    if ((invoice.data?.snapshot as any)?.dyno_removed_sig === tuningSig(haystack)) return;


    const dynoLines = (parts.data as any[]).filter(isDynoLine);

    // Clean up any duplicate tuning lines created by earlier versions.
    if (dynoLines.length > 1) {
      const extras = dynoLines.slice(1).map((p) => p.id);
      (async () => {
        await supabase.from("parts").delete().in("id", extras);
        qc.invalidateQueries({ queryKey: ["invoice-parts", invoiceId, jobId] });
      })();
      return;
    }
    if (dynoLines.length === 1) return;
    // Guard against the effect firing twice before the insert lands.
    if (dynoGuard.current === jobId) return;
    dynoGuard.current = jobId;
    const make = (invoice.data as any)?.motorcycles?.make;
    const price = tunePriceForMake(make);
    // Part number: Harley-Davidson bikes use DYNOHD, Japanese/everything else DYNO.
    const partNo = tunePartNumberForMake(make);
    (async () => {
      const { error } = await supabase.from("parts").insert({
        job_id: jobId,
        name: "Dyno",
        part_number: partNo,
        supplier: "Custom tune",
        quantity: 1,
        retail: price,
        cost: price,
        on_invoice: true,
      });
      if (error) return;
      const fresh = await supabase.from("parts").select("*").eq("job_id", jobId);
      const partsSum = (fresh.data ?? []).reduce(
        (s: number, p: any) =>
          s +
          Number(p.retail ?? 0) * Number(p.quantity ?? 1) * (1 - Number(p.discount_pct ?? 0) / 100),
        0,
      );
      const m = invoiceMoney(
        invoice.data!.snapshot as any,
        Number(invoice.data!.labour_total),
        partsSum,
      );
      const gst = m.gst;
      const total = m.total;
      await supabase
        .from("invoices")
        .update({ parts_total: partsSum, gst, total })
        .eq("id", invoiceId);
      qc.invalidateQueries({ queryKey: ["invoice-parts", invoiceId, jobId] });
      qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
    })();
  }, [invoice.data, parts.data, invoiceId, qc]);



  /* Keep the invoice totals in sync with the job card: parts/fluids added or
     changed on the job after the invoice was created are picked up here. */
  useEffect(() => {
    const jobId = invoice.data?.job_id;
    if (!jobId || !parts.data) return;
    const partsSum =
      Math.round(
        (parts.data as any[]).reduce(
          (s, p) =>
            s +
            Number(p.retail ?? 0) *
              Number(p.quantity ?? 1) *
              (1 - Number(p.discount_pct ?? 0) / 100),
          0,
        ) * 100,
      ) / 100;
    const partsChanged = Math.abs(partsSum - Number(invoice.data?.parts_total ?? 0)) >= 0.005;
    // Self-heal: a draft whose stored total/GST no longer matches its own
    // labour + parts (e.g. labour edited elsewhere) gets recalculated.
    const expected = invoiceMoney(
      invoice.data!.snapshot as any,
      Number(invoice.data!.labour_total ?? 0),
      partsSum,
    );
    const totalStale =
      ["draft", "quote"].includes((invoice.data as any)?.status) &&
      (Math.abs(expected.total - Number(invoice.data?.total ?? 0)) >= 0.005 ||
        Math.abs(expected.gst - Number(invoice.data?.gst ?? 0)) >= 0.005);
    if (!partsChanged && !totalStale) return;
    (async () => {
      const m = invoiceMoney(
        invoice.data!.snapshot as any,
        Number(invoice.data!.labour_total ?? 0),
        partsSum,
      );
      const gst = m.gst;
      const total = m.total;
      const { error } = await supabase
        .from("invoices")
        .update({ parts_total: partsSum, gst, total })
        .eq("id", invoiceId);
      if (!error) qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
    })();
  }, [parts.data, invoice.data?.job_id, invoice.data?.parts_total, invoice.data?.labour_total, invoice.data?.total, invoice.data?.gst, invoiceId, qc]);


  const [previewOpen, setPreviewOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const getEmailHtml = useCallback(() => sheetRef.current?.outerHTML ?? "", []);

  /* Screen-only zoom: fits the A4 sheet to the container by default, but the
     user can zoom in and then scroll/drag the sheet around. Print is untouched. */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fitZoom, setFitZoom] = useState(0.9);
  const [zoomAdjust, setZoomAdjust] = useState(1);
  const screenZoom = Math.min(2, Math.max(0.25, fitZoom * zoomAdjust));

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const A4_PX = (210 / 25.4) * 96; // 210mm in CSS px
    const apply = () => {
      const w = el.clientWidth;
      if (w) setFitZoom(Math.min(0.9, Math.max(0.25, w / A4_PX)));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [invoice.data?.id]);

  /* Rule for every invoice: the sheet always ends exactly on a page boundary,
     so the notes + payment details + TOTAL block stays pinned to the bottom of
     the last A4 page instead of floating up after the last line item. */
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const PAGE_PX = (297 / 25.4) * 96;
    let busy = false;
    const snap = () => {
      if (busy) return;
      busy = true;
      el.style.minHeight = "0px";
      const pages = Math.max(1, Math.ceil((el.scrollHeight - 1) / PAGE_PX));
      el.style.minHeight = `${pages * PAGE_PX}px`;
      requestAnimationFrame(() => {
        busy = false;
      });
    };
    snap();
    const ro = new ResizeObserver(() => requestAnimationFrame(snap));
    ro.observe(el);
    return () => ro.disconnect();
  });



  /* Drag to pan when the sheet is bigger than the viewport. */
  const dragRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const onSheetPointerDown = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, button, a, [contenteditable='true']")) return;
    dragRef.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
  };
  const onSheetPointerMove = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    const d = dragRef.current;
    if (!el || !d) return;
    el.scrollLeft = d.sl - (e.clientX - d.x);
    el.scrollTop = d.st - (e.clientY - d.y);
  };
  const endDrag = () => {
    dragRef.current = null;
  };



  // Handle ?action=print|email passed in from "Create & print/email" on the new-invoice page.
  const actionFiredRef = useRef(false);
  useEffect(() => {
    if (!action || !invoice.data || actionFiredRef.current) return;
    actionFiredRef.current = true;
    const t = setTimeout(() => {
      if (action === "print") {
        setDownloadOnOpen(false);
        setPreviewOpen(true);
      }
      else if (action === "email") {
        emailInvoice();
      }
      nav({ to: "/invoices/$invoiceId", params: { invoiceId }, search: {}, replace: true });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, invoice.data]);

  // ---- Drag & drop reordering of line items -------------------------------
  // NOTE: these must stay ABOVE the early returns below — declaring hooks after a
  // conditional return crashes React with "Rendered more hooks than during the previous render".
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [dragArmed, setDragArmed] = useState<string | null>(null);

  if (invoice.isLoading)
    return (
      <div className="card-surface p-8 text-center text-sm text-muted-foreground">Loading…</div>
    );
  if (!invoice.data)
    return (
      <div className="card-surface p-8 text-center text-sm text-muted-foreground">
        Invoice not found.
      </div>
    );

  const inv = invoice.data;
  const defaultHours =
    (timeEntries.data ?? []).reduce((s: number, t: any) => s + Number(t.minutes ?? 0), 0) / 60;

  function lineNet(p: any) {
    const unit = Number(p.retail ?? 0);
    const qty = Number(p.quantity ?? 1);
    const disc = Number(p.discount_pct ?? 0);
    return unit * qty * (1 - disc / 100);
  }

  async function recomputeInvoiceTotals(nextLabour?: number) {
    const labour = Number(nextLabour ?? inv.labour_total);
    const partsSum = (parts.data ?? []).reduce((s: number, p: any) => s + lineNet(p), 0);
    const m = invoiceMoney(inv.snapshot as any, labour, partsSum); // inc GST
    const gst = m.gst;
    const total = m.total;
    const { error } = await supabase
      .from("invoices")
      .update({ labour_total: labour, parts_total: partsSum, gst, total })
      .eq("id", invoiceId);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
  }

  /** Saves a discount setting on the snapshot and re-prices the invoice. */
  async function saveDiscountMeta(patch: Record<string, unknown>) {
    const newSnap = { ...((inv.snapshot as any) ?? {}), ...patch };
    const partsSum = inv.job_id
      ? (parts.data ?? []).reduce((s: number, p: any) => s + lineNet(p), 0)
      : Number(inv.parts_total ?? 0);
    const m = invoiceMoney(newSnap, Number(inv.labour_total ?? 0), partsSum);
    const { error } = await supabase
      .from("invoices")
      .update({ snapshot: newSnap, parts_total: partsSum, gst: m.gst, total: m.total })
      .eq("id", invoiceId);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
  }

  async function applyInvoiceDiscount({ pct, amount }: { pct: number; amount: number }) {
    await saveDiscountMeta({ invoice_discount_pct: pct, invoice_discount_amount: amount });
  }

  async function applyLabourDiscount(pct: number) {
    await saveDiscountMeta({ labour_discount_pct: clampPct(pct) });
  }

  // ---- Labour / flat-rate line ------------------------------------------
  const labourTitle = ((inv.snapshot as any)?.labour_title ?? "Labour") as string;
  const rateKey = labourTitle.trim().toLowerCase() || "labour";
  const learnedRate = (learnedRates.data ?? []).find(
    (r: any) => String(r.service_type).toLowerCase() === rateKey,
  )?.rate;
  const snapRate = (inv.snapshot as any)?.labour_rate;
  const labourRate =
    Number(snapRate) > 0
      ? Number(snapRate)
      : Number(learnedRate) > 0
        ? Number(learnedRate)
        : LABOUR_RATE;

  async function learnRate(rate: number) {
    if (!(rate > 0)) return;
    await supabase
      .from("labour_rate_defaults")
      .upsert(
        { service_type: rateKey, rate, updated_at: new Date().toISOString(), updated_by: user?.id ?? null },
        { onConflict: "service_type" },
      );
    qc.invalidateQueries({ queryKey: ["labour-rate-defaults"] });
  }

  async function updateLabour({
    qty,
    unit,
    amount,
  }: {
    qty?: number;
    unit?: number;
    amount?: number;
  }) {
    const currentLabour = Number(inv.labour_total);
    const currentUnit = labourRate;
    const currentQty = currentUnit > 0 ? currentLabour / currentUnit : 0;
    let nextAmount = currentLabour;
    let nextRate: number | undefined;
    if (amount !== undefined) {
      nextAmount = amount;
      // Keep qty as-is and derive the rate so a flat charge (qty 1 · $950) sticks
      if (currentQty > 0) nextRate = amount / currentQty;
    } else if (qty !== undefined) {
      nextAmount = qty * (unit ?? currentUnit);
      if (unit !== undefined) nextRate = unit;
    } else if (unit !== undefined) {
      nextAmount = (currentQty || 1) * unit;
      nextRate = unit;
    }
    nextAmount = Math.round(nextAmount * 100) / 100;
    if (nextRate !== undefined && nextRate > 0) {
      const rounded = Math.round(nextRate * 100) / 100;
      await saveSnapshotMeta({ labour_rate: rounded });
      await learnRate(rounded);
    }
    await recomputeInvoiceTotals(nextAmount);
  }


  const snapTechId = (inv?.snapshot as any)?.technician_id as string | null | undefined;
  const technicianId =
    snapTechId !== undefined && snapTechId !== null
      ? snapTechId
      : ((inv?.jobs as any)?.technician_id ?? (inv?.jobs as any)?.assigned_tech_id ?? null);
  const technicianName = (inv.refund_of_invoice_id ? (inv.snapshot as any)?.technician_name : null) ?? technicians.find((t) => t.id === technicianId)?.full_name ?? "";

  async function saveSnapshotMeta(patch: Record<string, unknown>) {
    const newSnap = { ...((inv.snapshot as any) ?? {}), ...patch };
    const { error } = await supabase
      .from("invoices")
      .update({ snapshot: newSnap })
      .eq("id", invoiceId);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
  }

  // ---- Drag & drop reordering of line items -------------------------------

  function rowDragProps(key: string, onReorder: (from: string, to: string) => void) {
    return {
      draggable: dragArmed === key,
      onDragStart: (e: React.DragEvent) => {
        setDragKey(key);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", key);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!dragKey) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (overKey !== key) setOverKey(key);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        if (dragKey && dragKey !== key) onReorder(dragKey, key);
        setDragKey(null);
        setOverKey(null);
        setDragArmed(null);
      },
      onDragEnd: () => {
        setDragKey(null);
        setOverKey(null);
        setDragArmed(null);
      },
      className: `border-b border-border/40 align-top group ${dragKey === key ? "opacity-40" : ""} ${
        overKey === key && dragKey !== key ? "bg-primary/5 outline outline-1 outline-primary/50" : ""
      }`,
    };
  }

  function DragHandle({ rowKey }: { rowKey: string }) {
    return (
      <button
        type="button"
        onMouseDown={() => setDragArmed(rowKey)}
        onMouseUp={() => setDragArmed(null)}
        onTouchStart={() => setDragArmed(rowKey)}
        className="no-print shrink-0 cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-foreground opacity-0 group-hover:opacity-100"
        title="Drag to reorder"
        aria-label="Drag to reorder line"
      >
        <GripVertical className="h-4 w-4" />
      </button>
    );
  }

  async function persistPartOrder(keys: string[]) {
    const labourIdx = keys.indexOf("labour");
    if (labourIdx >= 0) {
      const newSnap = { ...((inv.snapshot as any) ?? {}), labour_sort: labourIdx };
      await supabase.from("invoices").update({ snapshot: newSnap }).eq("id", invoiceId);
    }
    await Promise.all(
      keys
        .map((k, i) => ({ k, i }))
        .filter(({ k }) => k !== "labour")
        .map(({ k, i }) => supabase.from("parts").update({ sort_order: i } as any).eq("id", k)),
    );
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
    qc.invalidateQueries({ queryKey: ["invoice-parts", invoiceId] });
  }

  function reorderKeys(keys: string[], from: string, to: string) {
    const next = [...keys];
    const fromIdx = next.indexOf(from);
    const toIdx = next.indexOf(to);
    if (fromIdx < 0 || toIdx < 0) return next;
    next.splice(toIdx, 0, next.splice(fromIdx, 1)[0]!);
    return next;
  }

  async function moveSnapshotLine(from: string, to: string) {
    const items = currentSnapshotLines();
    const fromIdx = Number(from);
    const toIdx = Number(to);
    if (Number.isNaN(fromIdx) || Number.isNaN(toIdx)) return;
    const next = [...items];
    next.splice(toIdx, 0, next.splice(fromIdx, 1)[0]!);
    await saveSnapshotLines(next);
  }

  async function removeLabourLine() {
    await saveSnapshotMeta({ labour_hidden: true });
    await recomputeInvoiceTotals(0);
  }

  async function restoreLabourLine() {
    await saveSnapshotMeta({ labour_hidden: false });
    await recomputeInvoiceTotals(defaultHours * labourRate);
  }

  async function updatePart(
    id: string,
    patch: {
      quantity?: number;
      retail?: number;
      name?: string;
      supplier?: string;
      part_number?: string;
      discount_pct?: number;
    },
  ) {
    const before = (parts.data ?? []).find((p: any) => p.id === id) as any;
    const { error } = await supabase.from("parts").update(patch).eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (patch.part_number != null || patch.supplier != null) {
      await learnPartNaming({
        previous: {
          part_number: before?.part_number,
          name: before?.name,
          supplier: before?.supplier,
        },
        // Learn from the finished line (both halves), not just the edited cell.
        next: {
          part_number: patch.part_number ?? before?.part_number,
          supplier: patch.supplier ?? before?.supplier,
        },
        skipPartId: id,
      });
    }

    if (patch.retail != null) {
      const existing = before;
      await learnInventoryPrice(
        [
          patch.part_number ?? existing?.part_number,
          patch.name ?? existing?.name,
          patch.supplier ?? existing?.supplier,
        ],
        patch.retail,
      );
    }
    await refreshPartsTotals();
  }

  /* The DESCRIPTION cell is the product description (parts.name). We also keep
     the legacy `supplier` text in sync so naming/price learning keeps working. */
  async function updatePartDescription(id: string, value: string) {
    await updatePart(id, { name: value, supplier: value });
  }

  async function refreshPartsTotals() {
    await qc.invalidateQueries({ queryKey: ["invoice-parts", invoiceId, inv.job_id] });
    const fresh = await supabase.from("parts").select("*").eq("job_id", inv.job_id!);
    const partsSum = (fresh.data ?? []).reduce((s: number, p: any) => s + lineNet(p), 0);
    const m = invoiceMoney(inv.snapshot as any, Number(inv.labour_total), partsSum);
    const gst = m.gst;
    const total = m.total;
    await supabase
      .from("invoices")
      .update({ parts_total: partsSum, gst, total })
      .eq("id", invoiceId);
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
  }

  async function addJobPart() {
    if (!inv.job_id) return;
    const { error } = await supabase.from("parts").insert({
      job_id: inv.job_id,
      name: "New item",
      quantity: 1,
      cost: 0,
      retail: 0,
      discount_pct: 0,
      added_by: user?.id,
    } as any);
    if (error) {
      toast.error(error.message);
      return;
    }
    await refreshPartsTotals();
  }

  async function addConsumables() {
    if (consumablesPending.current) return;
    consumablesPending.current = true;
    setAddingConsumables(true);
    try {
      if (inv.job_id) {
        const { error } = await supabase.from("parts").insert({
          job_id: inv.job_id,
          part_number: "Consumables",
          name: "Workshop consumables: Washers, lubricants, etc",
          supplier: "Workshop consumables: Washers, lubricants, etc",
          quantity: 1,
          cost: 0,
          retail: 0,
          discount_pct: 0,
          on_invoice: true,
          added_by: user?.id,
        } as any);
        if (error) throw error;
        await refreshPartsTotals();
      } else {
        await saveSnapshotLines([
          ...currentSnapshotLines(),
          { item_name: "Consumables", description: "Workshop consumables: Washers, lubricants, etc", quantity: 1, unit: 0, discount_pct: 0 },
        ]);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add consumables");
    } finally {
      consumablesPending.current = false;
      setAddingConsumables(false);
    }
  }

  async function deletePart(id: string) {
    const target = (parts.data ?? []).find((p: any) => p.id === id) as any;
    const isDyno = isDynoLine(target ?? {});
    const { error } = await supabase.from("parts").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (isDyno) {
      const job = (invoice.data as any)?.jobs ?? {};
      let performed = "";
      try {
        performed = JSON.stringify(job.service_data ?? {});
      } catch {
        performed = "";
      }
      const haystack = `${job.title ?? ""} ${job.description ?? ""} ${performed}`.toLowerCase();
      await saveSnapshotMeta({ dyno_removed_sig: tuningSig(haystack) });
    }
    await refreshPartsTotals();
  }

  async function saveSnapshotLines(
    items: { kind?: "part" | "labour"; item_name?: string; description: string; quantity: number; unit: number; discount_pct?: number }[],
  ) {
    const lineNet = (l: any) =>
      Number(l.unit || 0) * Number(l.quantity || 0) * (1 - Number(l.discount_pct ?? 0) / 100);
    const labourSum = items
      .filter((l) => (l.kind ?? "part") === "labour")
      .reduce((s, l) => s + lineNet(l), 0);
    const partsSum = items
      .filter((l) => (l.kind ?? "part") !== "labour")
      .reduce((s, l) => s + lineNet(l), 0);
    const newSnap = { ...((inv.snapshot as any) ?? {}), line_items: items };
    const m = invoiceMoney(newSnap, labourSum, partsSum);
    const gst = m.gst;
    const total = m.total;
    const { error } = await supabase
      .from("invoices")
      .update({ snapshot: newSnap, labour_total: labourSum, parts_total: partsSum, gst, total })
      .eq("id", invoiceId);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
  }
  function currentSnapshotLines(): {
    kind?: "part" | "labour";
    item_name?: string;
    description: string;
    quantity: number;
    unit: number;
    discount_pct?: number;
  }[] {
    const items = (inv.snapshot as any)?.line_items;
    return Array.isArray(items) ? items : [];
  }
  async function addSnapshotLine() {
    await saveSnapshotLines([
      ...currentSnapshotLines(),
      { description: "New item", quantity: 1, unit: 0, discount_pct: 0 },
    ]);
  }
  async function updateSnapshotLine(
    idx: number,
    patch: Partial<{ kind: "part" | "labour"; description: string; quantity: number; unit: number; discount_pct: number }>,
  ) {
    const items = currentSnapshotLines().map((it, i) => (i === idx ? { ...it, ...patch } : it));
    if (patch.unit != null && (items[idx]?.kind ?? "part") !== "labour") {
      const line = items[idx] as any;
      await learnInventoryPrice(
        [line?.part_number, line?.item, line?.description],
        patch.unit,
      );
    }
    await saveSnapshotLines(items);
  }
  async function removeSnapshotLine(idx: number) {
    await saveSnapshotLines(currentSnapshotLines().filter((_, i) => i !== idx));
  }
  const customer = inv.customers;
  const isInsurance = !!inv.is_insurance;
  const isQuote = String(inv.status ?? "").toLowerCase() === "quote";
  const isRefund = Boolean(inv.refund_of_invoice_id);
  const documentLabel = isRefund ? "Credit note" : isQuote ? "Quote" : "Invoice";
  const insurerName = inv.insurer_name;
  const insurerRef = inv.insurer_claim_ref;
  const bike = inv.motorcycles;
  const issuedAt = new Date(inv.invoice_date ?? inv.created_at);
  const dueAt = new Date(issuedAt);
  dueAt.setDate(dueAt.getDate() + 5);
  const money = invoiceMoney(
    inv.snapshot as any,
    Number(inv.labour_total),
    Number(inv.parts_total),
  );
  const subtotalEx = gstBreakdown(Number(inv.total), Number(inv.gst)).subtotal;
  const priceLabel = isInsurance ? "excl GST" : "incl GST";
  const shown = (value: number) => displayedPrice(value, isInsurance);

  /* --- WOF / Rego on the invoice -------------------------------------------
     The compliance dates recorded on the bike are printed under "Motorcycle". */
  const fmtDate = (d?: string | null) =>
    d ? new Date(d).toLocaleDateString("en-GB") : null;
  const wofExpiryStr = fmtDate((bike as any)?.wof_expiry);
  const regoExpiryStr = fmtDate((bike as any)?.rego_expiry);

  function emailInvoice() {
    const to = isInsurance ? "" : (customer?.email ?? "");
    const name = isInsurance
      ? insurerName || "insurer"
      : customer
        ? `${customer.first_name ?? ""}`.trim()
        : "there";
    const subject = `${documentLabel} ${inv.invoice_number} from Motorcycle Doctors`;
    const body = [
      `Hi ${name || "there"},`,
      ``,
      `Thank you for choosing Motorcycle Doctors and trusting us with your motorcycle.`,
      ``,
      `Please find your ${documentLabel.toLowerCase()} ${inv.invoice_number} attached as a PDF, including the full breakdown.`,
      ``,
      `If you have any questions, simply reply to this email — we're happy to help.`,
      ``,
      `Kind regards,`,
      `The Motorcycle Doctors team`,
    ].join("\n");
    if (isInsurance) { toast.error("Email is not available for insurance invoices."); return; }
    emailMutation.reset();
    emailPreparation.current++;
    setEmailPdf("");
    setEmailPdfError("");
    setEmailTo(to);
    setEmailSubject(subject);
    setEmailMessage(body);
    setEmailOpen(true);
  }

  async function convertQuote() {
    setConverting(true);
    const yr = new Date().getFullYear();
    const { data: last } = await supabase
      .from("invoices")
      .select("invoice_number")
      .like("invoice_number", `MCD-${yr}-%`)
      .order("invoice_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const lastSeq = last?.invoice_number ? Number(last.invoice_number.split("-").pop()) : 0;
    const invoice_number = `MCD-${yr}-${String(Math.max(lastSeq + 1, 1000)).padStart(5, "0")}`;
    const { error } = await supabase
      .from("invoices")
      .update({ status: "draft", invoice_number, invoice_date: new Date().toISOString().slice(0, 10) })
      .eq("id", invoiceId);
    setConverting(false);
    if (error) return toast.error(error.message);
    toast.success(`Converted to invoice ${invoice_number}`);
    await qc.invalidateQueries();
  }

  const canDelete = isAdmin && ["draft", "unpaid", "quote"].includes((inv.status ?? "").toLowerCase());

  // Disc % column only appears when at least one line has a discount.
  const snapshotItems: any[] = Array.isArray((inv.snapshot as any)?.line_items)
    ? (inv.snapshot as any).line_items
    : [];
  const labourDisc = clampPct((inv.snapshot as any)?.labour_discount_pct ?? 0);
  const labourNetAmount = money2(Number(inv.labour_total ?? 0) * (1 - labourDisc / 100));
  const hasDiscount =
    labourDisc > 0 ||
    (inv.job_id
      ? (parts.data ?? []).some((p: any) => Number(p.discount_pct ?? 0) > 0)
      : snapshotItems.some((it) => Number(it?.discount_pct ?? 0) > 0));

  async function deleteInvoice() {
    const { error } = await supabase.from("invoices").delete().eq("id", invoiceId);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Invoice deleted");
    qc.invalidateQueries({ queryKey: ["invoices"] });
    nav({ to: "/invoices" });
  }

  return (
    <FixedDocumentContext.Provider value={isRefund}>
    <Dialog open={emailOpen} onOpenChange={(open) => { if (!emailMutation.isPending) setEmailOpen(open); }}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Email {documentLabel.toLowerCase()}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (emailMutation.isPending) return;
          if (!emailPdf) return;
          const parsed = invoiceEmailSchema.safeParse({ invoiceId, to: emailTo, subject: emailSubject, message: emailMessage, pdfBase64: emailPdf });
          if (!parsed.success) { toast.error("Enter a valid recipient, subject and message."); return; }
          emailMutation.mutate({ data: parsed.data });
        }}>
          <p className="text-sm text-muted-foreground">From: <strong>{COMPANY_EMAIL}</strong></p>
          {!customer?.email && <p className="text-sm text-muted-foreground">This customer has no saved email. An administrator can enter the recipient below.</p>}
          <div className="space-y-2"><Label htmlFor="invoice-email-to">Recipient email</Label>
            <Input id="invoice-email-to" type="email" required value={emailTo} onChange={(e) => setEmailTo(e.target.value)} disabled={emailMutation.isPending || !isAdmin} />
          </div>
          <div className="space-y-2"><Label htmlFor="invoice-email-subject">Subject</Label>
            <Input id="invoice-email-subject" required maxLength={200} value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} disabled={emailMutation.isPending} />
          </div>
          <div className="space-y-2"><Label htmlFor="invoice-email-message">Message preview</Label>
            <Textarea id="invoice-email-message" required maxLength={20000} rows={12} value={emailMessage} onChange={(e) => setEmailMessage(e.target.value)} disabled={emailMutation.isPending} />
          </div>
          <div className="rounded-md border border-border bg-muted/30 p-3 text-sm" role="status">
            {emailPdf ? `Attached: ${invoicePdfFilename(inv.invoice_number)}` : emailPdfError ? "PDF could not be prepared" : "Preparing invoice PDF…"}
          </div>
          {emailPdfError && <p role="alert" className="text-sm text-destructive">{emailPdfError} Close and reopen Email to try again.</p>}
          <p className="text-xs text-muted-foreground">Sends the message above with the invoice PDF attached. The recipient is used for this email only.</p>
          {emailMutation.data && !emailMutation.data.ok && <p role="alert" className="text-sm text-destructive">{emailMutation.data.error}</p>}
          {emailMutation.error && <p role="alert" className="text-sm text-destructive">{emailMutation.error.message}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={emailMutation.isPending} onClick={() => setEmailOpen(false)}>Cancel</Button>
            <Button type="submit" className="red-surface" disabled={emailMutation.isPending || !emailTo.trim() || !emailPdf}>{emailMutation.isPending ? "Sending…" : "Send email"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
    <InvoicePrintPreview
      open={emailOpen}
      onOpenChange={() => {}}
      title={`${documentLabel} ${inv.invoice_number}`}
      pdfFilename={invoicePdfFilename(inv.invoice_number)}
      getHtml={getEmailHtml}
      onPdfReady={async (blob) => {
        try {
          const encoded = await invoicePdfBase64(blob);
          if (emailPreparation.current === preparationId) setEmailPdf(encoded);
        } catch (error) {
          if (emailPreparation.current === preparationId) setEmailPdfError(error instanceof Error ? error.message : "Could not prepare invoice PDF");
        }
      }}
      onPdfError={(error) => { if (emailPreparation.current === preparationId) setEmailPdfError(error.message); }}
    />
    <div className="space-y-5 mx-auto invoice-page w-full max-w-[1200px]">
      <style>{`
        /* The sheet on screen is a true A4 page (210 x 297mm) including the
           print margins, so what you see is exactly what prints. */
        .invoice-sheet {
          width: 210mm;
          min-height: 297mm;
          padding-block: 6mm;
          margin-inline: auto;
          display: flex;
          flex-direction: column;
          position: relative;

          /* The invoice is always printed on white paper, so the sheet uses a
             light version of the app palette (brand red kept) regardless of
             the active theme. Screen = preview = printout. */
          --background: oklch(1 0 0);
          --foreground: oklch(0.18 0 0);
          --card: oklch(1 0 0);
          --card-foreground: oklch(0.18 0 0);
          --muted: oklch(0.96 0 0);
          --muted-foreground: oklch(0.44 0 0);
          --accent: oklch(0.96 0.01 255);
          --accent-foreground: oklch(0.18 0 0);
          --border: oklch(0.86 0 0);
          --input: oklch(0.9 0 0);
          --primary: oklch(0.52 0.22 25);
          --primary-foreground: oklch(0.99 0.01 90);
          --destructive: oklch(0.5 0.22 25);
          background: oklch(1 0 0) !important;
          color: oklch(0.18 0 0) !important;
          color-scheme: light;
        }

        /* On-screen guide showing where each A4 sheet ends.
           Screen only — it must never reach the printed page. */
        @media screen {
          .invoice-sheet::after {
            content: "";
            position: absolute;
            inset: 0;
            pointer-events: none;
            background-image: repeating-linear-gradient(
              to bottom,
              transparent 0,
              transparent calc(297mm - 1px),
              color-mix(in oklab, var(--primary) 70%, transparent) calc(297mm - 1px),
              color-mix(in oklab, var(--primary) 70%, transparent) 297mm
            );
          }
        }

        /* Inside the print-preview iframe the page box is provided by @page,
           so the sheet must fill it instead of forcing its own A4 size. */
        .sheet .invoice-sheet,
        .sheet-inner .invoice-sheet {
          width: 100% !important;
          min-height: 0 !important;
          padding-block: 0 !important;
          margin: 0 !important;
          border: 0 !important;
          border-radius: 0 !important;
          overflow: visible !important;
        }
        .sheet .invoice-sheet::after,
        .sheet-inner .invoice-sheet::after { display: none !important; }

        /* Screen only: shrink the A4 sheet so the whole page width is visible
           and easier to navigate. Layout/print output is untouched. */
        @media screen {
          .invoice-a4-scroll { overflow: auto; max-width: 100%; max-height: 80vh; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; cursor: grab; }
          .invoice-a4-scroll:active { cursor: grabbing; }
          .invoice-a4-scroll > .invoice-sheet { zoom: var(--izoom, 0.9); }

        }
        @media print {
          .invoice-a4-scroll > .invoice-sheet { zoom: 1 !important; }
        }



        @media print {
          /* Safe paper margins so nothing sits on the very edge of the sheet. */
          @page { size: A4 portrait; margin: 10mm; }
          html, body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * { visibility: hidden !important; }
          .invoice-page, .invoice-page * { visibility: visible !important; }
          .invoice-page {
            position: absolute; left: 0; top: 0;
            width: 100%; max-width: none; margin: 0; padding: 0;
          }
          .invoice-sheet {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            width: 100% !important;
            min-height: calc(297mm - 20mm) !important;
            padding-block: 0 !important;
          }
          .invoice-sheet::after { display: none !important; }
          /* Keep blocks intact but allow the invoice to run onto more pages */
          .invoice-sheet table { page-break-inside: auto; }
          .invoice-sheet tr { page-break-inside: avoid; }
          .invoice-sheet [data-print-section] { page-break-inside: avoid; }
          /* Repeat the items header on page 2 and keep header/totals intact,
             so the direct printout matches the preview exactly. */
          .invoice-sheet table[data-invoice-items] thead { display: table-header-group; }
          .invoice-sheet [data-invoice-totals] { page-break-inside: avoid; }
          .invoice-sheet [data-invoice-header] { page-break-inside: avoid; page-break-after: avoid; }
          .invoice-sheet .bg-background { background: #ffffff !important; }
          .invoice-sheet .border-border { border-color: #e5e7eb !important; }
          .no-print, .print\\:hidden { display: none !important; }
          .print-only { display: inline !important; }
          .print-hide-empty { display: none !important; }
        }
        .print-only { display: none; }
      `}</style>



      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:flex print:hidden">
        <Button
          onClick={() => nav({ to: "/invoices" })}
          size="icon"
          aria-label="Back to invoices"
          className="red-surface"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
            {isRefund ? "Credit note" : isQuote ? "Quote" : "Invoice"}
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold truncate">
            {inv.invoice_number}
          </h1>
        </div>
        <div className="col-span-2 flex items-center gap-2 flex-wrap justify-end">
          {(inv.job_id || (inv.snapshot as any)?.original_job_id) && (
            <Button asChild className="red-surface gap-2">
              <Link to="/jobs/$jobId" params={{ jobId: inv.job_id ?? (inv.snapshot as any)?.original_job_id }}>
                <Wrench className="h-4 w-4" /> Job Card
              </Link>
            </Button>
          )}
          <Button
            onClick={emailInvoice}
            className="red-surface gap-2"
            disabled={isInsurance}
            title={
              isInsurance
                ? "Email is not available for insurance invoices"
                : customer?.email
                  ? `Email to ${customer.email}`
                  : "Enter a recipient email address"
            }
          >
            <Mail className="h-4 w-4" /> Email
          </Button>
          <Button onClick={() => { setDownloadOnOpen(isQuote); setPreviewOpen(true); }} className="red-surface gap-2">
            <FileDown className="h-4 w-4" /> {isQuote ? "Download PDF" : "Save PDF"}
          </Button>
          <Button onClick={() => { setDownloadOnOpen(false); setPreviewOpen(true); }} className="red-surface gap-2">
            <Printer className="h-4 w-4" /> Preview & print
          </Button>
          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button className="red-surface gap-2">
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete {documentLabel.toLowerCase()} {inv.invoice_number}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes the {documentLabel.toLowerCase()}.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={deleteInvoice}>Delete</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </header>

      <div className={!isQuote && !isRefund ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] print:block" : "mx-auto max-w-[220mm]"}>
      {!isQuote && !isRefund && <aside aria-label="Invoice total and payments" className="min-w-0 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-5 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto print:hidden">
      <PaymentsCard
        invoiceId={invoiceId}
        total={Number(inv.total ?? 0)}
        status={String(inv.status ?? "unpaid")}
        paidAmount={Number(inv.paid_amount ?? 0)}
      />
      <section aria-label="Email history" className="card-surface mt-4 space-y-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" />Email history</h2>
        <p className="text-xs text-muted-foreground">Latest 50 confirmed sends from {COMPANY_EMAIL}</p>
        {emailHistory.isPending ? <p className="text-sm text-muted-foreground">Loading email history…</p>
          : emailHistory.isError ? <div className="space-y-2"><p role="alert" className="text-sm text-destructive">Unable to load email history.</p><Button variant="outline" size="sm" onClick={() => emailHistory.refetch()}>Retry email history</Button></div>
          : !emailHistory.data?.length ? <p className="text-sm text-muted-foreground">No recorded email sends yet.</p>
          : <ul className="max-h-80 space-y-3 overflow-y-auto">{emailHistory.data.map((entry) => <li key={entry.id} className="space-y-1 border-t border-border pt-3 text-sm">
            <span className="text-xs font-semibold text-primary">Sent</span>
            <p className="break-all font-medium">{entry.recipient}</p>
            <p className="break-words text-xs text-muted-foreground">{entry.subject}</p>
            <time dateTime={entry.sent_at ?? undefined} className="block text-xs text-muted-foreground">{entry.sent_at ? new Date(entry.sent_at).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland", dateStyle: "medium", timeStyle: "short" }) + " (NZ)" : ""}</time>
          </li>)}</ul>}
      </section>
      </aside>}

      <div className="min-w-0 space-y-3 lg:col-start-1 lg:row-start-1">
      <div className="flex items-center justify-end gap-2 print:hidden">
        <span className="text-xs text-muted-foreground tabular-nums">
          {Math.round(screenZoom * 100)}%
        </span>
        <button
          onClick={() => setZoomAdjust((z) => Math.max(0.4, z - 0.15))}
          className="rounded-lg border border-border px-2.5 py-1 text-sm"
          title="Zoom out"
        >
          −
        </button>
        <button
          onClick={() => setZoomAdjust((z) => Math.min(3, z + 0.15))}
          className="rounded-lg border border-border px-2.5 py-1 text-sm"
          title="Zoom in"
        >
          +
        </button>
        <button
          onClick={() => setZoomAdjust(1)}
          className="rounded-lg border border-border px-2.5 py-1 text-xs"
        >
          Fit
        </button>
      </div>

      <div
        ref={scrollRef}
        className="invoice-a4-scroll"
        style={{ ["--izoom" as any]: String(screenZoom) }}
        onPointerDown={onSheetPointerDown}
        onPointerMove={onSheetPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
      >

      <div ref={sheetRef} className={`card-surface invoice-sheet overflow-hidden ${isRefund ? "credit-note-sheet" : ""}`}>
        {isRefund && <style>{`.credit-note-sheet button, .credit-note-sheet select, .credit-note-sheet .no-print:not([data-pricing-notice]) { display: none !important; } .credit-note-sheet .print-only { display: inline !important; }`}</style>}
        <div data-pricing-notice className="no-print print:hidden border-b border-primary/30 bg-primary/10 px-6 py-2 text-xs font-semibold text-foreground">{pricingNotice(isInsurance)}</div>
        {/* Letterhead — the logo is the strongest brand element, so it leads */}
        <div data-invoice-header className="bg-background border-b-2 border-border px-6 pt-3 pb-4 text-foreground">
          <div className="flex items-start justify-between gap-6">
            <div className="flex items-center gap-5">
              <img
                src={logoAsset.url}
                alt="Motorcycle Doctors"
                className="h-28 w-28 object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="font-display text-3xl font-black tracking-tight leading-none">
                  Motorcycle Doctors
                </div>
                <div className="text-[0.7rem] uppercase tracking-[0.22em] text-muted-foreground mt-1">
                  Motorcycle Doctors LTD
                </div>
                <div className="text-[0.68rem] uppercase tracking-[0.18em] text-muted-foreground">
                  GST Reg N° 99386185
                </div>
                <div className="text-[0.72rem] leading-relaxed text-muted-foreground mt-2">
                  94 Wairau Rd, Wairau Valley, Auckland
                  <br />
                  0800 668 663 · services@mcdr.co.nz
                  <br />
                  www.motorcycle-doctors.co.nz
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[0.7rem] uppercase tracking-[0.3em] text-muted-foreground">
                {isRefund ? "Credit Note" : isQuote ? "Quote / Estimate" : "Tax Invoice"}
              </div>
              <div className="font-display text-3xl font-black leading-none mt-1">
                {inv.invoice_number}
              </div>
            </div>
          </div>
        </div>




        {isRefund && (
          <div data-print-section="refund" className="border-b border-border bg-muted/30 px-6 py-2 text-xs">
            <span className="font-semibold uppercase tracking-wider">Credit against {(inv.snapshot as any)?.refund_for ?? "original invoice"}</span>
            <span className="text-muted-foreground"> · Supply Correction Information · {inv.invoice_date ? new Date(inv.invoice_date).toLocaleDateString("en-GB") : ""}</span>
            <div className="mt-1"><b>Reason:</b> {(inv.snapshot as any)?.refund_reason ?? inv.notes}</div>
            {(inv.snapshot as any)?.previous_document_number && <div className="mt-1 text-muted-foreground">Previously recorded as {(inv.snapshot as any).previous_document_number}</div>}
          </div>
        )}
        <div className="px-6 pt-4 pb-3 space-y-4 flex-1 flex flex-col">
          {/* Bill to · Motorcycle · invoice meta */}
          <div
            data-print-section="meta"
            className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-[0.82rem] rounded-lg border border-border px-5 py-4"
          >
            <div className="min-w-0">
              <div className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground pb-1 mb-1.5 border-b border-border">
                {isRefund ? "Credit to" : isQuote ? "Quote for" : "Bill to"}
              </div>
              {(() => {
                const snap = (inv.snapshot as any) ?? {};
                const defaultName = isInsurance
                  ? insurerName || "Insurance claim"
                  : customer
                    ? `${customer.first_name ?? ""} ${customer.last_name ?? ""}`.trim() || "—"
                    : "—";
                const defaultDetail = isInsurance
                  ? [insurerRef ? `Claim ref: ${insurerRef}` : null].filter(Boolean).join("\n")
                  : [customer?.phone || null, customer?.email || null].filter(Boolean).join("\n");
                const name = (snap.bill_to_name as string | undefined) ?? defaultName;
                const detail = (snap.bill_to_detail as string | undefined) ?? defaultDetail;
                return (
                  <>
                    <EditableText
                      value={name}
                      onCommit={(v) => saveSnapshotMeta({ bill_to_name: v || defaultName })}
                      className="font-bold text-base leading-tight block"
                      placeholder={isQuote ? "Customer name" : "Bill to name"}
                    />
                    <EditableText
                      value={detail}
                      multiline
                      onCommit={(v) => saveSnapshotMeta({ bill_to_detail: v })}
                      className="text-muted-foreground mt-0.5 block whitespace-pre-line"
                      placeholder="Add details (phone, email, claim ref…)"
                    />
                  </>
                );
              })()}
            </div>

            <div className={`min-w-0${bike && fullBike(bike as any).trim() ? "" : " print-hide-empty"}`}>
              <div className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground pb-1 mb-1.5 border-b border-border">
                Motorcycle
              </div>
              <div className="font-bold text-base leading-tight truncate">
                {bike ? fullBike(bike as any) : "—"}
              </div>
              <div className="text-muted-foreground truncate mt-0.5">
                {[
                  bike?.rego ? `Rego ${bike.rego}` : null,
                  (inv.jobs?.odometer ?? bike?.mileage) != null
                    ? `${Number(inv.jobs?.odometer ?? bike?.mileage).toLocaleString()} km`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </div>
              {(wofExpiryStr || regoExpiryStr) && (
                <div className="text-muted-foreground mt-0.5 truncate">
                  {[
                    wofExpiryStr ? `WOF exp ${wofExpiryStr}` : null,
                    regoExpiryStr ? `Rego exp ${regoExpiryStr}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
            </div>
            <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 pt-3 border-t border-border text-[0.78rem]">
              <span className="flex flex-col">
                <span className="text-[0.62rem] uppercase tracking-[0.18em] text-muted-foreground">{isRefund ? "Credit date" : "Issued"}</span>
                <b className="text-foreground tabular-nums">{issuedAt.toLocaleDateString("en-GB")}</b>
              </span>
              {!isQuote && !isRefund && <span className="flex flex-col">
                <span className="text-[0.62rem] uppercase tracking-[0.18em] text-muted-foreground">Due</span>
                <b className="text-foreground tabular-nums">{dueAt.toLocaleDateString("en-GB")}</b>
              </span>}
              <span className={`flex flex-col${inv.jobs ? "" : " print-hide-empty"}`}>
                <span className="text-[0.62rem] uppercase tracking-[0.18em] text-muted-foreground">Job</span>
                <b className="text-foreground">{inv.jobs ? `#${inv.jobs.job_number}` : "—"}</b>
              </span>
              <span className={`flex flex-col min-w-0${technicianName ? "" : " print-hide-empty"}`}>
                <span className="text-[0.62rem] uppercase tracking-[0.18em] text-muted-foreground">Technician</span>
                <b className="text-foreground print-only">{technicianName || "—"}</b>

                <select
                  className="no-print rounded-md border border-border bg-background px-1 py-0.5 text-xs font-semibold text-foreground"
                  value={technicianId ?? ""}
                  onChange={(e) => saveSnapshotMeta({ technician_id: e.target.value || null })}
                >
                  <option value="">—</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          </div>


          {/* Work performed — recorded on the job card */}
          {(() => {
            const hidden: string[] = Array.isArray((inv.snapshot as any)?.work_performed_hidden)
              ? (inv.snapshot as any).work_performed_hidden
              : [];
            const all = readWorkPerformed((inv.jobs as any)?.service_data);
            const wp = all.filter((w) => !hidden.includes(w.id));
            if (!all.length) return null;
            return (
              <div className="pt-4 border-t border-border" data-print-section="work-performed">
                <div className="font-display text-sm uppercase tracking-wider text-muted-foreground mb-1.5 font-semibold">
                  Work performed
                </div>
                {wp.length === 0 && (
                  <div className="text-xs text-muted-foreground italic no-print">
                    All entries hidden on this {documentLabel.toLowerCase()}.
                  </div>
                )}
                <div className="space-y-2">
                  {wp.map((w) => (
                    <div key={w.id} className="group flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-semibold">{w.title}</div>
                        {w.detail && (
                          <div className="text-xs text-muted-foreground whitespace-pre-wrap mt-0.5">
                            {w.detail}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() =>
                          saveSnapshotMeta({ work_performed_hidden: [...hidden, w.id] })
                        }
                        className="no-print opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive p-0.5"
                        title={`Remove from this ${documentLabel.toLowerCase()}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                {hidden.length > 0 && (
                  <button
                    onClick={() => saveSnapshotMeta({ work_performed_hidden: [] })}
                    className="no-print mt-3 text-[0.625rem] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    Restore {hidden.length} hidden {hidden.length === 1 ? "entry" : "entries"}
                  </button>
                )}
              </div>
            );
          })()}

          {/* Line items */}
          <div className="pt-4 border-t border-border">
            <table data-invoice-items className="w-full align-top">
              <colgroup>
                <col className="w-[22%]" />
                <col />
                <col className="w-16" />
                <col className="w-24" />
                {hasDiscount && <col className="w-20" />}
                <col className="w-28" />
              </colgroup>
              <thead>
                <tr className="text-left text-[0.7rem] uppercase tracking-wider text-muted-foreground border-b border-border">
                  <th className="py-1 pr-1.5 font-bold w-[22%]">Item</th>
                  <th className="py-1 pr-1.5 font-bold">Description</th>
                  <th className="py-1.5 pl-3 pr-6 text-right font-bold w-16">Qty</th>
                  <th className="py-1.5 pl-3 pr-6 text-right font-bold w-24">Price</th>
                  {hasDiscount && (
                    <th className="py-1.5 pl-3 pr-6 text-right font-bold w-20">Disc %</th>
                  )}
                  <th className="py-1.5 pl-3 pr-6 text-right font-bold w-28">Total</th>

                </tr>
              </thead>

              <tbody className="text-[0.72rem]">
                {inv.job_id &&
                  (() => {
                    const labourVisible = !(inv.snapshot as any)?.labour_hidden;
                    const partList: any[] = parts.data ?? [];
                    const refs: { key: string; sort: number }[] = [];
                    if (labourVisible)
                      refs.push({
                        key: "labour",
                        sort: Number((inv.snapshot as any)?.labour_sort ?? -1),
                      });
                    partList.forEach((p, i) =>
                      refs.push({ key: p.id, sort: Number(p.sort_order ?? i) }),
                    );
                    refs.sort((a, b) => a.sort - b.sort);
                    const keys = refs.map((r) => r.key);
                    const onReorder = (from: string, to: string) =>
                      persistPartOrder(reorderKeys(keys, from, to));

                    const renderLabour = () => {
                      const rate = labourRate;
                      const hourly = Math.abs(rate - LABOUR_RATE) < 0.01;
                      const hours = rate > 0 ? Number(inv.labour_total) / rate : 0;
                      const delta = hours - defaultHours;
                      const snap = (inv.snapshot as any) ?? {};
                      const title = snap.labour_title ?? "Labour";
                      // Work performed is already listed in its own section above —
                      // never repeat it in the labour line description.
                      const wpText = readWorkPerformed((inv.jobs as any)?.service_data)
                        .map((w) => (w.detail ? `${w.title}\n${w.detail}` : w.title))
                        .join("\n\n");
                      const savedDesc =
                        snap.labour_desc && snap.labour_desc.trim() === wpText.trim()
                          ? undefined
                          : snap.labour_desc;
                      const desc =
                        savedDesc ??
                        (hourly
                          ? `Workshop labour · $${shown(rate).toFixed(2)}/hr (${priceLabel})`
                          : `${title} · $${shown(rate).toFixed(2)} each (${priceLabel})`);

                      const deltaLabel =
                        !hourly || Math.abs(delta) < 0.01
                          ? null
                          : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}h vs tracked`;

                      return (
                        <tr key="labour" {...rowDragProps("labour", onReorder)}>

                          <td className="py-1 pr-1.5 align-top">
                            <div className="flex items-start gap-2">
                              <DragHandle rowKey="labour" />
                              <EditableText
                                value={title}
                                onCommit={(v) =>
                                  saveSnapshotMeta({ labour_title: v || "Workshop labour" })
                                }
                                className="font-medium leading-snug"
                              />
                            </div>
                          </td>
                          <td className="py-1 pr-1.5 align-top text-muted-foreground">
                            <EditableText
                              value={desc}
                              multiline
                              placeholder="Describe the work performed…"
                              onCommit={(v) => saveSnapshotMeta({ labour_desc: v })}
                              className="text-muted-foreground leading-snug whitespace-pre-wrap"
                            />
                            {hourly && defaultHours > 0 && (
                              <span className="no-print"> · tracked {defaultHours.toFixed(2)}h</span>
                            )}
                          </td>
                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={hours}
                              onCommit={(n) => updateLabour({ qty: n })}
                              suffix={hourly ? "h" : ""}
                            />

                            {deltaLabel && (
                              <div
                                className={`text-[0.625rem] mt-0.5 no-print ${delta > 0 ? "text-amber-500" : "text-emerald-500"}`}
                              >
                                {deltaLabel}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={rate}
                              onCommit={(n) => updateLabour({ unit: n })}
                              prefix="$" insurance={isInsurance}
                            />
                            {!hasDiscount && (
                              <button
                                onClick={() => applyLabourDiscount(10)}
                                className="no-print block ml-auto mt-0.5 text-[0.625rem] text-muted-foreground hover:text-primary opacity-0 group-hover:opacity-100"
                                title="Add a discount on labour"
                              >
                                + Disc
                              </button>
                            )}
                          </td>
                          {hasDiscount && (
                            <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                              <div className="inline-flex items-center gap-1">
                                <EditableNumber
                                  value={labourDisc}
                                  suffix="%"
                                  onCommit={(n) => applyLabourDiscount(n)}
                                  className={labourDisc > 0 ? "text-emerald-500 font-semibold" : ""}
                                />
                                {labourDisc > 0 && (
                                  <button
                                    onClick={() => applyLabourDiscount(0)}
                                    className="no-print text-muted-foreground hover:text-destructive"
                                    title="Remove discount"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                          <td className="py-1.5 pl-3 pr-6 text-right font-semibold align-top tabular-nums relative">
                            <div className="flex items-start justify-end">
                              <div className="text-right">
                                <EditableNumber
                                  value={Number(inv.labour_total)}
                                  onCommit={(n) => updateLabour({ amount: n })}
                                  prefix="$" insurance={isInsurance}
                                  className={
                                    labourDisc > 0
                                      ? "text-[0.625rem] text-muted-foreground line-through"
                                      : ""
                                  }
                                />
                                {labourDisc > 0 && (
                                  <div className="tabular-nums">
                                    ${shown(labourNetAmount).toFixed(2)}
                                    <div className="text-[0.625rem] text-emerald-500 font-semibold">
                                      −${shown(Number(inv.labour_total) - labourNetAmount).toFixed(2)} ({labourDisc}% off)
                                    </div>
                                  </div>
                                )}
                              </div>
                              <button
                                onClick={removeLabourLine}
                                className="no-print absolute right-0 top-3 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                                title="Remove labour line"
                              >
                                <Trash2 className="h-3.5 w-3.5 inline" />
                              </button>
                            </div>
                          </td>
                        </tr>

                      );
                    };

                    const renderPart = (p: any) => {
                      const unit = Number(p.retail ?? 0);
                      const qty = Number(p.quantity ?? 1);
                      const disc = Number(p.discount_pct ?? 0);
                      const gross = unit * qty;
                      const net = gross * (1 - disc / 100);
                      const isConsumable = `${p.name ?? ""} ${p.supplier ?? ""}`
                        .toLowerCase()
                        .includes("consumable");
                      const derived = partDisplay(p, { invent: false });
                      // Anything typed by hand wins over the derived label, so
                      // edits to ITEM / DESCRIPTION always show exactly as saved.
                      // "New item" is the placeholder a fresh line starts with:
                      // never let it hide a description typed into the row.
                      const typedName = (p.name ?? "").trim();
                      const itemLabel = (p.part_number ?? "").trim() || derived.item;
                      // A name that is the placeholder or just repeats the ITEM
                      // label carries no product detail — fall through to the
                      // hand-typed text (supplier) or the derived description.
                      const nameUsable =
                        !!typedName &&
                        !/^new item$/i.test(typedName) &&
                        typedName.toLowerCase() !== itemLabel.toLowerCase();
                      const display = {
                        item: itemLabel,
                        description:
                          (nameUsable ? typedName : "") ||
                          (p.supplier ?? "").trim() ||
                          derived.description,
                      };
                      return (
                        <tr key={p.id} {...rowDragProps(p.id, onReorder)}>
                          <td className="py-1 pr-1.5 align-top">
                            <div className="flex items-start gap-2">
                              <DragHandle rowKey={p.id} />
                              <EditableText
                                value={display.item}
                                onCommit={(v) => updatePart(p.id, { part_number: v })}
                                placeholder="—"
                                className="font-medium leading-snug flex-1"
                              />
                              <button
                                onClick={() => {
                                  setLibrarySearch("");
                                  setLibraryTarget({ kind: "part", id: p.id });
                                }}
                                className="no-print shrink-0 rounded border border-border p-1 text-muted-foreground hover:text-foreground hover:border-primary"
                                title="Pick from inventory library"
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-1 pr-1.5 align-top">
                            <EditableText
                              value={display.description}
                              onCommit={(v) => updatePartDescription(p.id, v)}
                              multiline={isConsumable}
                              placeholder={
                                isConsumable
                                  ? "Washers, lubricants, cleaners, degreaser, rags…"
                                  : "—"
                              }
                              className="text-muted-foreground block leading-snug whitespace-pre-wrap"
                            />
                          </td>

                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={qty}
                              decimals={2}
                              trim
                              step="0.5"
                              onCommit={(n) => updatePart(p.id, { quantity: n })}
                            />
                          </td>
                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={unit}
                              prefix="$" insurance={isInsurance}
                              onCommit={(n) => updatePart(p.id, { retail: n })}
                            />
                            {!hasDiscount && (
                              <button
                                onClick={() => updatePart(p.id, { discount_pct: 10 })}
                                className="no-print block ml-auto mt-0.5 text-[0.625rem] text-muted-foreground hover:text-primary opacity-0 group-hover:opacity-100"
                                title="Add a discount on this line"
                              >
                                + Disc
                              </button>
                            )}
                          </td>
                          {hasDiscount && (
                            <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                              <div className="inline-flex items-center gap-1">
                                <EditableNumber
                                  value={disc}
                                  suffix="%"
                                  onCommit={(n) =>
                                    updatePart(p.id, {
                                      discount_pct: Math.max(0, Math.min(100, n)),
                                    })
                                  }
                                  className={disc > 0 ? "text-emerald-500 font-semibold" : ""}
                                />
                                {disc > 0 && (
                                  <button
                                    onClick={() => updatePart(p.id, { discount_pct: 0 })}
                                    className="no-print text-muted-foreground hover:text-destructive"
                                    title="Remove discount"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                          <td className="py-1.5 pl-3 pr-6 text-right font-semibold align-top tabular-nums relative">

                            <div className="flex items-start justify-end">
                              <div className="text-right">
                                {disc > 0 && (
                                  <div className="text-[0.625rem] text-muted-foreground line-through tabular-nums">
                                    ${shown(gross).toFixed(2)}
                                  </div>
                                )}
                                <span className="tabular-nums">${shown(net).toFixed(2)}</span>
                                {disc > 0 && (
                                  <div className="text-[0.625rem] text-emerald-500 font-semibold">
                                    −${shown(gross - net).toFixed(2)} ({disc}% off)
                                  </div>
                                )}
                              </div>
                              <button
                                onClick={() => deletePart(p.id)}
                                className="no-print absolute right-0 top-3 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                                title="Remove line"
                              >
                                <Trash2 className="h-3.5 w-3.5 inline" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    };

                    return refs.map((r) =>
                      r.key === "labour"
                        ? renderLabour()
                        : renderPart(partList.find((p) => p.id === r.key)),
                    );
                  })()}
                {inv.job_id && (
                  <tr className="no-print">
                    <td colSpan={hasDiscount ? 6 : 5} className="pt-2">
                      <button
                        onClick={addJobPart}
                        className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="h-3 w-3" /> Add line item
                      </button>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        disabled={addingConsumables}
                        onClick={addConsumables}
                        className="ml-3 h-auto p-0 text-xs gap-1 no-print"
                      >
                        <Plus className="h-3 w-3" /> Add consumables
                      </Button>
                      {(inv.snapshot as any)?.labour_hidden && (
                        <button
                          onClick={restoreLabourLine}
                          className="ml-4 text-xs text-primary hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="h-3 w-3" /> Add workshop labour
                        </button>
                      )}
                    </td>
                  </tr>
                )}
                {!inv.job_id &&
                  (() => {
                    const items: {
                      kind?: "part" | "labour";
                      item_name?: string;
                      description: string;
                      quantity: number;
                      unit: number;
                      discount_pct?: number;
                    }[] = Array.isArray((inv.snapshot as any)?.line_items)
                      ? (inv.snapshot as any).line_items
                      : [];
                    if (items.length === 0) {
                      return (
                        <tr>
                          <td
                            colSpan={hasDiscount ? 6 : 5}
                            className="py-6 text-center text-xs text-muted-foreground"
                          >
                            No line items.{" "}
                            <button
                              onClick={() => addSnapshotLine()}
                              className="text-primary underline no-print"
                            >
                              Add one
                            </button>
                          </td>
                        </tr>
                      );
                    }
                    return items.map((it, idx) => {
                      const disc = Number(it.discount_pct ?? 0);
                      const gross = Number(it.unit) * Number(it.quantity);
                      const net = gross * (1 - disc / 100);
                      const itemName = it.item_name?.trim() ? it.item_name : it.description;
                      const detail = it.item_name?.trim() ? it.description : "";
                      return (
                        <tr key={idx} {...rowDragProps(String(idx), moveSnapshotLine)}>
                          <td className="py-1 pr-1.5 align-top">
                            <div className="flex items-start gap-2">
                              <DragHandle rowKey={String(idx)} />
                              <EditableText
                                value={itemName}
                                onCommit={(v) =>
                                  updateSnapshotLine(
                                    idx,
                                    it.item_name?.trim()
                                      ? ({ item_name: v } as any)
                                      : { description: v },
                                  )
                                }
                                className="font-medium leading-snug flex-1"
                              />
                              <button
                                onClick={() => {
                                  setLibrarySearch("");
                                  setLibraryTarget({ kind: "snapshot", idx });
                                }}
                                className="no-print shrink-0 rounded border border-border p-1 text-muted-foreground hover:text-foreground hover:border-primary"
                                title="Pick from inventory library"
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-1 pr-1.5 align-top">
                            <EditableText
                              value={detail}
                              multiline
                              placeholder="—"
                              onCommit={(v) =>
                                updateSnapshotLine(
                                  idx,
                                  it.item_name?.trim()
                                    ? { description: v }
                                    : ({ item_name: itemName, description: v } as any),
                                )
                              }
                              className="text-muted-foreground block leading-snug whitespace-pre-wrap"
                            />
                          </td>
                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={Number(it.quantity)}
                              decimals={2}
                              trim
                              step="0.5"
                              onCommit={(n) => updateSnapshotLine(idx, { quantity: n })}
                            />
                          </td>
                          <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                            <EditableNumber
                              value={Number(it.unit)}
                              prefix="$" insurance={isInsurance}
                              onCommit={(n) => updateSnapshotLine(idx, { unit: n })}
                            />
                            {!hasDiscount && (
                              <button
                                onClick={() => updateSnapshotLine(idx, { discount_pct: 10 })}
                                className="no-print block ml-auto mt-0.5 text-[0.625rem] text-muted-foreground hover:text-primary opacity-0 group-hover:opacity-100"
                                title="Add a discount on this line"
                              >
                                + Disc
                              </button>
                            )}
                          </td>
                          {hasDiscount && (
                            <td className="py-1.5 pl-3 pr-6 text-right align-top tabular-nums">
                              <div className="inline-flex items-center gap-1">
                                <EditableNumber
                                  value={disc}
                                  suffix="%"
                                  onCommit={(n) =>
                                    updateSnapshotLine(idx, {
                                      discount_pct: Math.max(0, Math.min(100, n)),
                                    })
                                  }
                                  className={disc > 0 ? "text-emerald-500 font-semibold" : ""}
                                />
                                {disc > 0 && (
                                  <button
                                    onClick={() => updateSnapshotLine(idx, { discount_pct: 0 })}
                                    className="no-print text-muted-foreground hover:text-destructive"
                                    title="Remove discount"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                          <td className="py-1.5 pl-3 pr-6 text-right font-semibold align-top tabular-nums relative">
                            <div className="flex items-start justify-end">
                              <div className="text-right">
                                {disc > 0 && (
                                  <div className="text-[0.625rem] text-muted-foreground line-through tabular-nums">
                                    ${shown(gross).toFixed(2)}
                                  </div>
                                )}
                                <span className="tabular-nums">${shown(net).toFixed(2)}</span>
                                {disc > 0 && (
                                  <div className="text-[0.625rem] text-emerald-500 font-semibold">
                                    −${shown(gross - net).toFixed(2)} ({disc}% off)
                                  </div>
                                )}
                              </div>
                              <button
                                onClick={() => removeSnapshotLine(idx)}
                                className="no-print absolute right-0 top-3 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                                title="Remove line"
                              >
                                <Trash2 className="h-3.5 w-3.5 inline" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    });
                  })()}

                {!inv.job_id && !isRefund && (
                  <tr className="no-print">
                    <td colSpan={hasDiscount ? 6 : 5} className="pt-2">
                      <button
                        onClick={() => addSnapshotLine()}
                        className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="h-3 w-3" /> Add line item
                      </button>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        disabled={addingConsumables}
                        onClick={addConsumables}
                        className="ml-3 h-auto p-0 text-xs gap-1 no-print"
                      >
                        <Plus className="h-3 w-3" /> Add consumables
                      </Button>
                    </td>
                  </tr>
                )}
                {inv.job_id &&
                  Number(inv.labour_total) === 0 &&
                  (parts.data ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={hasDiscount ? 6 : 5}
                        className="py-6 text-center text-xs text-muted-foreground"
                      >
                        No line items
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>

          {/* Notes + payment/totals block — always anchored to the bottom of the
              A4 sheet, even when the notes are hidden (empty) in print. */}
          <div style={{ marginTop: "auto" }}>
          <div
            data-print-section="notes"
            className={`pt-3 border-t border-border${(inv.notes ?? "").trim() ? "" : " print-hide-empty"}`}
          >
            <NotesBox
              invoiceId={invoiceId}
              initial={inv.notes ?? ""}
              suggestion={readCustomerNotes((inv.jobs as any)?.service_data)}
              onSaved={() => qc.invalidateQueries({ queryKey: ["invoice", invoiceId] })}
            />
          </div>

          {/* Payment details + totals — anchored to the bottom of the A4 sheet.
              Both blocks share the same top edge: the "Payment Details" header
              aligns with "Labour ({priceLabel})" and each following row lines up. */}
          <div data-invoice-totals className="pt-3 mt-3 border-t border-border text-xs">
            {!isRefund && (
              <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                <div data-print-section="payment" className="flex-1 font-display text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground">
                  {!isQuote && "Payment Details"}
                </div>
                <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                  <span className="text-muted-foreground">Labour ({priceLabel})</span>
                  <span className="tabular-nums">
                    {money.labourDiscPct > 0 && (
                      <span className="mr-1 text-[0.625rem] text-muted-foreground line-through">
                        ${shown(Number(inv.labour_total)).toFixed(2)}
                      </span>
                    )}
                    ${shown(money.labourNet).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            {!isRefund && (
              <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                <div data-print-section="payment" className="flex-1">
                  {!isQuote && <><span className="text-muted-foreground">Account:</span> Motorcycle Doctors LTD</>}
                </div>
                <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                  <span className="text-muted-foreground">Parts ({priceLabel})</span>
                  <span className="tabular-nums">${shown(Number(inv.parts_total)).toFixed(2)}</span>
                </div>
              </div>
            )}

            {money.discount > 0 && (
              <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                <div data-print-section="payment" className="flex-1" />
                <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                  <span className="text-emerald-600 font-semibold">
                    Discount{money.discountPct > 0 ? ` (${money.discountPct}%)` : ""}
                  </span>
                  <span className="tabular-nums text-emerald-600 font-semibold">
                    −${shown(money.discount).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
              <div data-print-section="payment" className="flex-1">
                {!isQuote && !isRefund && <><span className="text-muted-foreground">Bank:</span> ASB Bank</>}
              </div>
              <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                <span className="text-muted-foreground">Subtotal (excl GST)</span>
                <span className="tabular-nums">${subtotalEx.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
              <div data-print-section="payment" className="flex-1">
                {!isQuote && !isRefund && <><span className="text-muted-foreground">Account #:</span> 12-3072-0008398-00</>}
              </div>
              <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4 pb-1 border-b border-border">
                <span className="text-muted-foreground">GST 15%</span>
                <span className="tabular-nums">${Number(inv.gst).toFixed(2)}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
              <div data-print-section="payment" className="flex-1">
                {!isQuote && !isRefund && <><span className="text-muted-foreground">Reference:</span> {inv.invoice_number}</>}
              </div>
              <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4 pt-2 mt-1 border-t-2 border-foreground/80 font-display font-black leading-none">
                <span className="text-base tracking-wide">TOTAL (incl GST)</span>
                <span className="text-primary tabular-nums text-2xl">
                  ${Number(inv.total).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Screen-only control for a discount on the final price. */}
            <div className="no-print mt-2 flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
              <div className="flex-1" />
              <div className="w-full sm:w-[17rem] flex items-center justify-between gap-3 text-[0.7rem]">
                {money.discount > 0 || money.discountPct > 0 ? (
                  <>
                    <span className="text-muted-foreground">Discount on total</span>
                    <div className="flex items-center gap-2">
                      <EditableNumber
                        value={money.discountPct}
                        suffix="%"
                        onCommit={(n) =>
                          applyInvoiceDiscount({ pct: clampPct(n), amount: 0 })
                        }
                        className="text-emerald-600 font-semibold"
                      />
                      <EditableNumber
                        value={money.discount}
                        prefix="$" insurance={isInsurance}
                        onCommit={(n) =>
                          applyInvoiceDiscount({ pct: 0, amount: Math.max(0, n) })
                        }
                        className="text-emerald-600 font-semibold"
                      />
                      <button
                        onClick={() => applyInvoiceDiscount({ pct: 0, amount: 0 })}
                        className="text-muted-foreground hover:text-destructive"
                        title="Remove discount"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    onClick={() => applyInvoiceDiscount({ pct: 10, amount: 0 })}
                    className="ml-auto text-primary hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="h-3 w-3" /> Discount on final price
                  </button>
                )}
              </div>
            </div>

            {(() => {
              if (isQuote) return null;
              if (isRefund) {
                return <div data-print-section="credit-refund" className="mt-3 pt-2 border-t border-border space-y-1">
                  <div className="font-semibold">Refund recorded against this credit note</div>
                  {(invRefunds.data ?? []).map((r: any) => <div key={r.id} className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{methodLabel(r.method)} · {new Date(r.refunded_on).toLocaleDateString("en-GB")}{r.reference ? ` · ${r.reference}` : ""}</span>
                    <span className="tabular-nums font-semibold">${Number(r.amount).toFixed(2)}</span>
                  </div>)}
                </div>;
              }
              const pays = invPayments.data ?? [];
              const refs = invRefunds.data ?? [];
              const paid = pays.reduce((a: number, p: any) => a + Number(p.amount || 0), 0);
              const refunded = refs.reduce((a: number, r: any) => a + Number(r.amount || 0), 0);
              if (paid <= 0 && refunded <= 0) return null;
              const netReceived = refundableAmount(paid, refunded);
              return (
                <div className="mt-1.5 pt-1.5 border-t border-border space-y-0.5">
                  <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                    <div className="flex-1" />
                    <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                      <span className="text-muted-foreground">Total paid</span>
                      <span className="tabular-nums">${paid.toFixed(2)}</span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                    <div className="flex-1" />
                    <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4">
                      <span className="text-muted-foreground">Total refunded</span>
                      <span className="tabular-nums text-primary">−${refunded.toFixed(2)}</span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row justify-between gap-1 sm:gap-6">
                    <div className="flex-1" />
                    <div className="w-full sm:w-[17rem] flex items-baseline justify-between gap-4 border-t border-border pt-1.5 font-display font-black">
                      <span>FINAL TOTAL</span>
                      <span className="tabular-nums text-base">${netReceived.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
          </div>


        </div>
      </div>
      </div>


      </div>
      </div>

      {inv.refund_of_invoice_id && (
        <div className="print:hidden text-center">
          <Link
            to="/invoices/$invoiceId"
            params={{ invoiceId: inv.refund_of_invoice_id }}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            Back to original invoice {(inv.snapshot as any)?.refund_for ?? ""}
          </Link>
        </div>
      )}

      {(inv.job_id || (inv.snapshot as any)?.original_job_id) && (
        <div className="print:hidden text-center">
          <Link
            to="/jobs/$jobId"
            params={{ jobId: inv.job_id ?? (inv.snapshot as any)?.original_job_id }}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            Back to job card
          </Link>
        </div>
      )}

      {isQuote && isAdmin && (
        <div className="flex justify-end border-t border-border pt-4 print:hidden">
          <Button onClick={convertQuote} disabled={converting} className="red-surface gap-2">
            <Check className="h-4 w-4" /> {converting ? "Creating invoice…" : "Create invoice"}
          </Button>
        </div>
      )}

      <InvoicePrintPreview
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={`${documentLabel} ${inv.invoice_number} — preview`}
        pdfFilename={isQuote ? `${inv.invoice_number}.pdf` : undefined}
        downloadOnOpen={downloadOnOpen}
        getHtml={() => sheetRef.current?.outerHTML ?? ""}
      />


      {/* Inventory library picker — used by both job-linked parts and standalone snapshot lines */}
      <Dialog open={!!libraryTarget} onOpenChange={(o) => !o && setLibraryTarget(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Pick from inventory library</DialogTitle>
            <p className="text-xs text-muted-foreground">{pricingNotice(isInsurance)}</p>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              autoFocus
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
              placeholder="Search by ITEM, description, brand…"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-background text-sm outline-none focus:border-primary"
            />
          </div>

          <NewInventoryItemForm
            defaultName={librarySearch}
            insurance={isInsurance}
            onCreated={async (it) => {
              await library.refetch();
              const price = Number(it.unit_price ?? 0);
              const name = [it.sku, it.name].filter(Boolean).join(" — ");
              const partNo = derivePartNumber(it);
              if (libraryTarget?.kind === "snapshot") {
                await updateSnapshotLine(libraryTarget.idx, { description: name, unit: price });
              } else if (libraryTarget?.kind === "part") {
                await updatePart(libraryTarget.id, {
                  name: it.name ?? name,
                  part_number: partNo,
                  retail: price,
                  supplier: "",
                });
              }
              setLibraryTarget(null);
            }}
          />

          <div className="overflow-y-auto flex-1 -mx-1 px-1">
            {(() => {
              const q = librarySearch.toLowerCase().trim();
              const items = (library.data ?? [])
                .filter(
                  (it: any) =>
                    !q ||
                    (it.name ?? "").toLowerCase().includes(q) ||
                    (it.sku ?? "").toLowerCase().includes(q) ||
                    (it.brand ?? "").toLowerCase().includes(q),
                )
                .slice()
                .sort((a: any, b: any) => {
                  const sa = (a.sku ?? "").toLowerCase().startsWith(q) ? 0 : 1;
                  const sb = (b.sku ?? "").toLowerCase().startsWith(q) ? 0 : 1;
                  return sa - sb || (a.sku ?? "").localeCompare(b.sku ?? "") || (a.name ?? "").localeCompare(b.name ?? "");
                });
              if (items.length === 0) {
                return (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    No items found.
                  </div>
                );
              }
              return (
                <ul className="divide-y divide-border">
                  {items.map((it: any) => (
                    <li key={it.id}>
                      <button
                        onClick={async () => {
                          const price = Number(it.unit_price ?? 0);
                          const name = [it.sku, it.name].filter(Boolean).join(" — ");
                          const partNo = (it.sku ?? "").trim() || derivePartNumber(it);
                          if (libraryTarget?.kind === "snapshot") {
                            await updateSnapshotLine(libraryTarget.idx, {
                              description: name,
                              unit: price,
                            });
                          } else if (libraryTarget?.kind === "part") {
                            await updatePart(libraryTarget.id, {
                              name: it.name ?? name,
                              part_number: partNo,
                              retail: price,
                              supplier: "",
                            });
                          }
                          setLibraryTarget(null);
                        }}
                        className="w-full text-left p-3 hover:bg-muted/40 rounded-md flex items-center gap-3"
                      >
                        <div className="w-40 shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground truncate">
                          {it.sku || "—"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm truncate">{it.name}</div>
                          {it.brand && <div className="text-xs text-muted-foreground truncate">{it.brand}</div>}
                        </div>
                        <div className="text-sm font-semibold tabular-nums">
                          ${shown(Number(it.unit_price ?? 0)).toFixed(2)}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              );
            })()}
          </div>
        </DialogContent>
      </Dialog>
    </div>
    </FixedDocumentContext.Provider>
  );
}

/** Quickly add a brand-new inventory item without leaving the invoice. */
function NewInventoryItemForm({
  defaultName,
  insurance,
  onCreated,
}: {
  defaultName: string;
  insurance: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onCreated: (item: any) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [brand, setBrand] = useState("");
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const n = (name || defaultName).trim();
    if (!n) return toast.error("Name is required");
    setSaving(true);
    const { data, error } = await supabase
      .from("inventory_items")
      .insert({
        name: n,
        sku:
          sku.trim() ||
          derivePartNumber({ name: n, brand: brand.trim() || null }),
        brand: brand.trim() || null,
        unit_price: storedPrice(Number(price) || 0, insurance),
        category: guessInventoryCategory(n),
        unit: categoryUnit(guessInventoryCategory(n)),
      })
      .select("*")
      .maybeSingle();
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`${n} added to inventory`);
    setName("");
    setSku("");
    setBrand("");
    setPrice("");
    setOpen(false);
    if (data) await onCreated(data);
  }

  if (!open) {
    return (
      <button
        onClick={() => {
          setName(defaultName);
          setOpen(true);
        }}
        className="mt-2 self-start inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary"
      >
        + New inventory item
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-lg border border-border p-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (e.g. Motul 7100 10W-40 1L)"
          className="col-span-2 px-3 py-2 rounded-lg border border-border bg-background text-sm outline-none focus:border-primary"
        />
        <input
          value={sku}
          onChange={(e) => setSku(e.target.value)}
          placeholder="SKU (optional)"
          className="px-3 py-2 rounded-lg border border-border bg-background text-sm outline-none focus:border-primary"
        />
        <input
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
          placeholder="Brand / supplier (optional)"
          className="px-3 py-2 rounded-lg border border-border bg-background text-sm outline-none focus:border-primary"
        />
        <input
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          inputMode="decimal"
          placeholder={insurance ? "Price excl. GST" : "Price incl. GST"}
          className="px-3 py-2 rounded-lg border border-border bg-background text-sm outline-none focus:border-primary"
        />
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save & use"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function NotesBox({
  invoiceId,
  initial,
  suggestion,
  onSaved,
}: {
  invoiceId: string;
  initial: string;
  suggestion?: string;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(initial);
  const fixedDocument = useContext(FixedDocumentContext);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    setValue(initial);
  }, [initial]);

  // Customer-facing notes written on the job card ("Notes for Invoice") are
  // seeded onto the invoice automatically when the invoice has none yet.
  const seeded = useRef(false);
  useEffect(() => {
    if (fixedDocument) return;
    if (seeded.current) return;
    if (initial.trim()) return;
    const s = (suggestion ?? "").trim();
    if (!s) return;
    seeded.current = true;
    setValue(s);
    void save(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, suggestion, fixedDocument]);

  async function save(next?: string) {
    if (fixedDocument) return;
    const text = next ?? value;
    if (text === initial) return;
    setSaving(true);
    const { error } = await supabase.from("invoices").update({ notes: text }).eq("id", invoiceId);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setSavedAt(Date.now());
    onSaved();
  }

  if (fixedDocument) return initial ? <div className="whitespace-pre-wrap text-sm">{initial}</div> : null;
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">Notes</div>
        <div className="text-[0.625rem] text-muted-foreground no-print">
          {saving ? "Saving…" : savedAt ? "Saved" : ""}
        </div>
      </div>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => save()}
        placeholder="Add notes for the customer — recommendations, follow-ups, parts to order next service…"
        rows={4}
        className="w-full rounded-lg border border-border bg-background/50 p-3 text-sm leading-relaxed outline-none focus:border-primary resize-y print:border-border print:bg-transparent print:resize-none"
      />
      {suggestion?.trim() && suggestion.trim() !== value.trim() && (
        <div className="mt-2 rounded-lg border border-dashed border-border bg-muted/30 p-3 no-print print:hidden">
          <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground mb-1">
            Technician notes from the job card
          </div>
          <p className="text-xs whitespace-pre-wrap text-muted-foreground">{suggestion}</p>
          <button
            onClick={() => {
              const merged = value.trim() ? `${value.trim()}\n${suggestion.trim()}` : suggestion.trim();
              setValue(merged);
              save(merged);
            }}
            className="mt-2 text-xs text-primary hover:underline"
          >
            Use these notes
          </button>
        </div>
      )}
    </div>
  );
}
