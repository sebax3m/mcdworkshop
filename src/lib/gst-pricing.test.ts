import { test } from "node:test";
import { strict as assert } from "node:assert";
import { displayedPrice, storedPrice, gstBreakdown, roundMoney } from "./gst-pricing";
test("insurance displays and edits a $100 net price without adding GST to the item", () => {
  assert.equal(displayedPrice(115, true), 100);
  assert.equal(storedPrice(100, true), 100 * 1.15);
});
test("customer item prices remain GST inclusive", () => {
  assert.equal(displayedPrice(115, false), 115);
  assert.equal(storedPrice(115, false), 115);
});
test("both documents show net subtotal, 15% GST and gross total", () => {
  assert.deepEqual(gstBreakdown(115), { subtotal: 100, gst: 15, total: 115 });
});
test("insurance quote unit prices survive conversion at quantity without rounding drift", () => {
  const unit = storedPrice(1.43, true);
  assert.equal(displayedPrice(unit, true), 1.43);
  assert.equal(roundMoney(unit * 10), 16.45);
});
test("historical stored total and GST retain their existing values", () => {
  assert.deepEqual(gstBreakdown(4621.92, 602.86), { subtotal: 4019.06, gst: 602.86, total: 4621.92 });
});
test("insurance discounts and excess retain the same tax basis", () => {
  assert.equal(displayedPrice(storedPrice(100, true) * 0.9, true), 90);
  assert.equal(displayedPrice(-1150, true), -1000);
});
