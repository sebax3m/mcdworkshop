import { roundMoney } from "./gst-pricing";

/** Refunds are stored as positive records; their linked documents are negative. */
export function refundableAmount(paid: number, refunded: number): number {
  return Math.max(0, roundMoney(Number(paid || 0) - Number(refunded || 0)));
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
