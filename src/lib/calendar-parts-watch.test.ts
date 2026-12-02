import { test } from "node:test";
import { strict as assert } from "node:assert";
import { calendarPartsWatch, calendarPartsAlerts, newCalendarPartOrder, type WatchBooking, type WatchPart } from "./calendar-parts-watch";

const booking: WatchBooking = { id: "tyre-booking", scheduled_date: "2026-12-03", service_type: "Tyres", status: "booked" };
test("a Tyres book-in is detected without creating an order", () => {
  const index = new Map<string, WatchPart[]>();
  assert.deepEqual(calendarPartsWatch([booking], index, []).map((r) => [r.description, r.status]), [["Tyres", "suggested"]]);
  assert.equal(index.size, 0);
});
test("instructions, complaints and notes contribute booking parts", () => {
  const items = calendarPartsWatch([{ ...booking, service_type: "Diagnostic", instructions: "Replace tyre", notes: "Battery", complaints: "Fork seals leaking" }], new Map(), []);
  assert.deepEqual(items.map((r) => r.description), ["Battery", "Fork Seals", "Tyres"]);
});
test("existing ordered tyres appear once with their saved status", () => {
  const items = calendarPartsWatch([booking], new Map([[booking.id, [{ id: "part", description: "Michelin rear tyre", status: "ordered" }]]]), []);
  assert.deepEqual(items.map((r) => r.status), ["ordered"]);
});
test("received or cancelled tyres are not suggested again", () => {
  for (const status of ["arrived", "cancelled"]) assert.equal(calendarPartsWatch([booking], new Map([[booking.id, [{ id: "part", description: "Tyres", status }]]]), []).length, 0);
});
test("saved in-stock decisions suppress inferred tyres", () => {
  assert.equal(calendarPartsWatch([booking], new Map(), [{ id: "r", booking_id: booking.id, description: "Tyres", status: "in_stock", booking_part_id: null }]).length, 0);
});
test("finished and cancelled book-ins are excluded", () => {
  for (const change of [{ job_completed: true }, { status: "cancelled" }]) assert.equal(calendarPartsWatch([{ ...booking, ...change }], new Map(), []).length, 0);
});
test("negated tyre instructions do not trigger a suggestion", () => {
  assert.equal(calendarPartsWatch([{ ...booking, service_type: "Diagnostic", instructions: "Tyres not required" }], new Map(), []).length, 0);
});
test("clutch work alone does not imply that a clutch cable is needed", () => {
  assert.equal(calendarPartsWatch([{ ...booking, service_type: "Diagnostic", instructions: "Clutch slipping" }], new Map(), []).length, 0);
});
test("Engine Oil is never automatically recommended for calendar alerts", () => {
  assert.equal(calendarPartsWatch([{ ...booking, service_type: "Oil change", instructions: "Engine oil" }], new Map(), []).some((r) => r.description === "Engine Oil"), false);
});
test("routine service templates alone do not imply a parts order", () => {
  assert.equal(calendarPartsWatch([{ ...booking, service_type: "Full Service" }], new Map(), []).length, 0);
});
test("Tyres alerts clear after ordering and remain for parts still to order", () => {
  for (const status of ["ordered", "shipped", "arrived", "cancelled"]) assert.equal(calendarPartsAlerts([booking], new Map([[booking.id, [{ id: "p", description: "Tyres", status }]]]), []).size, 0);
  assert.deepEqual(calendarPartsAlerts([booking], new Map([[booking.id, [{ id: "p", description: "Tyres", status: "needs_ordering" }]]]), []).get(booking.id), ["Tyres"]);
});
test("To order creates a pending Tyres record for this book-in, without an order date", () => {
  assert.deepEqual(newCalendarPartOrder("tyre-booking", "Tyres", false, "2026-12-02"), { booking_id: "tyre-booking", description: "Tyres", qty_required: 1, status: "needs_ordering" });
});
test("Already ordered records Tyres as ordered with an order date", () => {
  assert.deepEqual(newCalendarPartOrder("tyre-booking", "Tyres", true, "2026-12-02"), { booking_id: "tyre-booking", description: "Tyres", qty_required: 1, status: "ordered", ordered_at: "2026-12-02" });
});