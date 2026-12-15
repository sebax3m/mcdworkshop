/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Banknote, CreditCard, ExternalLink, Landmark, Plus, RotateCcw, Trash2 } from "lucide-react";
import { refundAmountError, refundableAmount, creditNoteReasonError, invoicePaymentTotals } from "@/lib/invoice-refunds";

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "eftpos", label: "EFTPOS" },
  { value: "transfer", label: "Bank transfer" },
  { value: "card", label: "Credit card" },
  { value: "other", label: "Other" },
] as const;

export function methodLabel(m: string) {
  return PAYMENT_METHODS.find((x) => x.value === m)?.label ?? m;
}

export function invoiceStatusMeta(status: string, paid: number, total: number, refunded = 0) {
  const s = (status || "").toLowerCase();
  if (s === "refund")
    return { label: "Credit note", className: "bg-primary/15 text-primary border-primary/30" };
  if (s === "quote")
    return { label: "Quote", className: "bg-sky-500/15 text-sky-400 border-sky-500/30" };
  if (refunded > 0 && paid > 0)
    return refunded + 0.005 >= paid
      ? { label: "Refunded", className: "bg-primary/15 text-primary border-primary/30" }
      : { label: "Part refunded", className: "bg-amber-500/15 text-amber-400 border-amber-500/30" };
  if (s === "paid" || (total > 0 && paid >= total))
    return { label: "Paid", className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" };
  if (s === "part_paid" || (paid > 0 && paid < total))
    return { label: "Part paid", className: "bg-amber-500/15 text-amber-400 border-amber-500/30" };
  if (s === "void" || s === "cancelled")
    return { label: "Void", className: "bg-muted text-muted-foreground border-border" };
  return { label: "Unpaid", className: "bg-red-500/15 text-red-400 border-red-500/30" };
}

const fmt = (n: number) => `$${Number(n || 0).toFixed(2)}`;

function MethodIcon({ m }: { m: string }) {
  if (m === "cash") return <Banknote className="h-4 w-4" />;
  if (m === "transfer") return <Landmark className="h-4 w-4" />;
  return <CreditCard className="h-4 w-4" />;
}

export function PaymentsCard({
  invoiceId,
  total,
  status,
  paidAmount,
}: {
  invoiceId: string;
  total: number;
  status: string;
  paidAmount: number;
}) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const payments = useQuery({
    queryKey: ["invoice-payments", invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoice_payments")
        .select("id, amount, method, paid_on, reference, note")
        .eq("invoice_id", invoiceId)
        .order("paid_on", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const refunds = useQuery({
    queryKey: ["invoice-refunds", invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("invoice_refunds")
        .select("id, refund_invoice_id, amount, method, refunded_on, reference, reason")
        .eq("invoice_id", invoiceId)
        .order("refunded_on", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const paid = (payments.data ?? []).reduce((a: number, p: any) => a + Number(p.amount || 0), 0);
  const refunded = (refunds.data ?? []).reduce((a: number, r: any) => a + Number(r.amount || 0), 0);
  const summary = invoicePaymentTotals(total, paid, refunded);
  const availableRefund = refundableAmount(paid, refunded);
  const outstanding = Math.max(0, Number(total || 0) - paid);
  const meta = invoiceStatusMeta(status, paid || Number(paidAmount || 0), Number(total || 0), refunded);

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("eftpos");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<string>("eftpos");
  const [refundDate, setRefundDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [refundReference, setRefundReference] = useState("");
  const [refundReason, setRefundReason] = useState("");

  function openForm() {
    setAmount(outstanding ? outstanding.toFixed(2) : "");
    setMethod("eftpos");
    setDate(new Date().toISOString().slice(0, 10));
    setReference("");
    setRefundOpen(false);
    setOpen(true);
  }

  function openRefundForm() {
    setRefundAmount(availableRefund.toFixed(2));
    setRefundMethod("eftpos");
    setRefundDate(new Date().toISOString().slice(0, 10));
    setRefundReference("");
    setRefundReason("");
    setOpen(false);
    setRefundOpen(true);
  }

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["invoice-payments", invoiceId] }),
      qc.invalidateQueries({ queryKey: ["invoice-refunds", invoiceId] }),
      qc.invalidateQueries({ queryKey: ["invoice", invoiceId] }),
      qc.invalidateQueries({ queryKey: ["invoices"] }),
      qc.invalidateQueries({ queryKey: ["analytics-invoices"] }),
    ]);
  }

  async function addPayment() {
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      toast.error("Enter a payment amount");
      return;
    }
    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("invoice_payments").insert({
      invoice_id: invoiceId,
      amount: amt,
      method,
      paid_on: date,
      reference: reference || null,
      created_by: u.user?.id ?? null,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Payment recorded");
    setOpen(false);
    await refresh();
  }

  async function addRefund() {
    const amt = Number(refundAmount);
    const validation = refundAmountError(amt, paid, refunded) ?? creditNoteReasonError(refundReason);
    if (validation) {
      toast.error(validation);
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("create_invoice_refund", {
      p_invoice_id: invoiceId,
      p_amount: amt,
      p_method: refundMethod,
      p_refunded_on: refundDate,
      p_reference: refundReference.trim(),
      p_reason: refundReason.trim(),
    });
    setSaving(false);
    if (error || !data?.[0]) {
      toast.error(error?.message ?? "Could not create the credit note");
      return;
    }
    const created = data[0];
    toast.success(`Credit note ${created.refund_invoice_number} created and refund recorded`);
    setRefundOpen(false);
    await refresh();
    nav({ to: "/invoices/$invoiceId", params: { invoiceId: created.refund_invoice_id } });
  }

  async function removePayment(id: string) {
    const target = (payments.data ?? []).find((p: any) => p.id === id);
    const remaining = paid - Number(target?.amount ?? 0);
    if (remaining + 0.005 < refunded) {
      toast.error("This payment cannot be removed because it would leave refunds greater than payments");
      return;
    }
    const { error } = await supabase.from("invoice_payments").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Payment removed");
    await refresh();
  }

  return (
    <div className="card-surface p-4 print:hidden space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold">Payments</h2>
        <span className={`rounded-full border px-2.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wider ${meta.className}`}>
          {meta.label}
        </span>
      </div>

      <div className="rounded-xl border-2 border-invoice-total-border bg-invoice-total text-invoice-total-foreground px-4 py-5 text-right shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wider">Invoice total (incl GST)</div>
        <div className="mt-2 font-display text-4xl font-black leading-tight tabular-nums">{fmt(summary.invoiceTotal)}</div>
      </div>

      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">Total paid</span>
          <span className="font-semibold tabular-nums">{fmt(paid)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="font-semibold">Balance due</span>
          <span className={`font-display text-xl font-bold tabular-nums ${outstanding > 0 ? "text-primary" : "text-foreground"}`}>{fmt(outstanding)}</span>
        </div>
      </div>
      <Button onClick={openForm} className="w-full gap-2">
        <Plus className="h-4 w-4" /> Record payment
      </Button>

      {open && (
        <div className="rounded-lg border border-border p-3 grid gap-3 grid-cols-2">
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Amount</Label>
            <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Method</Label>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
              {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Reference (optional)</Label>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div className="col-span-2 flex flex-wrap gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={addPayment} disabled={saving}>{saving ? "Saving…" : "Save payment"}</Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {(payments.data ?? []).map((p: any) => (
          <div key={p.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-muted text-primary"><MethodIcon m={p.method} /></span>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{fmt(p.amount)} · {methodLabel(p.method)}</div>
              <div className="text-xs text-muted-foreground truncate">{p.paid_on}{p.reference ? ` · ${p.reference}` : ""}</div>
            </div>
            <button onClick={() => removePayment(p.id)} className="text-muted-foreground hover:text-destructive" title="Remove payment">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {(payments.data ?? []).length === 0 && (
          <p className="text-sm text-muted-foreground">No payments recorded yet — this invoice is unpaid.</p>
        )}
      </div>

      <section aria-label="Refunds and credit notes" className="border-t border-border pt-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Refunds & credit notes</h3>
          <p className="mt-1 text-xs text-muted-foreground">Only needed when returning a payment.</p>
        </div>
        {refunded > 0 && (
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Total refunded</span>
              <span className="font-semibold tabular-nums">{fmt(refunded)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Final total after refunds</span>
              <span className="font-semibold tabular-nums">{fmt(summary.netPaid)}</span>
            </div>
          </div>
        )}
        <Button size="sm" variant="outline" onClick={openRefundForm} disabled={payments.isFetching || refunds.isFetching || availableRefund <= 0 || status === "draft"} className="w-full gap-2">
          <RotateCcw className="h-4 w-4" /> Record refund
        </Button>
      {refundOpen && (
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 grid gap-3 grid-cols-2">
          <div className="col-span-2">
            <div className="font-display font-bold">Record refund</div>
            <p className="text-xs text-muted-foreground">Up to {fmt(availableRefund)} available. Credit note · Supply Correction Information.</p>
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Refund amount</Label>
            <Input type="number" min="0.01" max={availableRefund} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Method</Label>
            <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)} className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
              {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Date</Label>
            <Input type="date" value={refundDate} onChange={(e) => setRefundDate(e.target.value)} />
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Reference (optional)</Label>
            <Input value={refundReference} onChange={(e) => setRefundReference(e.target.value)} />
          </div>
          <div className="space-y-1 col-span-2">
            <Label className="text-xs">Reason for credit note</Label>
            <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="e.g. Customer returned a part" />
          </div>
          <div className="col-span-2 flex flex-wrap gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => setRefundOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={addRefund} disabled={saving || payments.isFetching || refunds.isFetching} className="h-auto whitespace-normal gap-2 py-2">
              <RotateCcw className="h-4 w-4" /> {saving ? "Creating…" : "Save refund & create credit note"}
            </Button>
          </div>
        </div>
      )}

        {(refunds.data ?? []).map((r: any) => (
          <div key={r.id} className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-primary/10 text-primary"><RotateCcw className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <div className="font-medium">Refund {fmt(r.amount)} · {methodLabel(r.method)}</div>
              <div className="text-xs text-muted-foreground truncate">
                {r.refunded_on} · {r.reason}{r.reference ? ` · ${r.reference}` : ""}
              </div>
            </div>
            <Link to="/invoices/$invoiceId" params={{ invoiceId: r.refund_invoice_id }} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              View credit note <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        ))}
      </section>
    </div>
  );
}
