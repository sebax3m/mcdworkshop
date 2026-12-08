import { roundMoney } from "./gst-pricing";

/** Refunds are stored as positive records; their linked documents are negative. */
export function refundableAmount(paid: number, refunded: number): number {
  return Math.max(0, roundMoney(Number(paid || 0) - Number(refunded || 0)));
}

/** The sale total is independent of payments and refunds recorded against it. */
export function invoicePaymentTotals(total: number, paid: number, refunded: number) {
  return {
    invoiceTotal: Number(total || 0),
    totalPaid: paid,
    totalRefunded: refunded,
    netPaid: refundableAmount(paid, refunded),
  };
}

export function refundAmountError(amount: number, paid: number, refunded: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return "Enter a refund amount greater than zero";
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6)
    return "Use no more than two decimal places";
  const available = refundableAmount(paid, refunded);
  if (available <= 0) return "There is no paid amount available to refund";
  if (roundMoney(amount) > available)
    return `Refund cannot exceed the available $${available.toFixed(2)}`;
  return null;
}

export function refundDocumentTotals(amount: number) {
  const total = -roundMoney(amount);
  const gst = roundMoney((total * 0.15) / 1.15);
  return { total, gst, subtotal: roundMoney(total - gst) };
}

/** Credit notes must state why the original supply was corrected. */
export function creditNoteReasonError(reason: string): string | null {
  return reason.trim() ? null : "Enter a reason for the credit note";
}

/** Use the copied records, including intentional nulls, rather than live edits. */
export function creditNoteDetails(snapshot: Record<string, unknown>, customer: unknown, motorcycle: unknown) {
  return {
    customer: Object.hasOwn(snapshot, "customer_details") ? snapshot["customer_details"] : customer,
    motorcycle: Object.hasOwn(snapshot, "motorcycle_details") ? snapshot["motorcycle_details"] : motorcycle,
    job: snapshot["job_details"] ?? null,
  };
}
