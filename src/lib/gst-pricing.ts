/** Invoice/job/inventory amounts remain inclusive internally for existing integrations.
 * Insurance editing and presentation cross this boundary exactly once. */
export const GST_RATE = 0.15;
export const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export function displayedPrice(inclusive: number, insurance: boolean): number {
  return roundMoney(insurance ? inclusive / (1 + GST_RATE) : inclusive);
}
export function storedPrice(displayed: number, insurance: boolean): number {
  // Do not round converted unit prices: quantities otherwise compound rounding errors.
  return insurance ? displayed * (1 + GST_RATE) : displayed;
}
export function gstBreakdown(inclusive: number, gst?: number) {
  const total = roundMoney(inclusive);
  const tax = gst === undefined ? roundMoney(total * GST_RATE / (1 + GST_RATE)) : roundMoney(gst);
  return { subtotal: roundMoney(total - tax), gst: tax, total };
}
export function pricingNotice(insurance: boolean): string {
  return insurance
    ? "All item prices exclude GST. GST (15%) is added in the final totals."
    : "All item prices include GST. The GST portion is shown in the final totals.";
}
