import { test } from "node:test";
import { strict as assert } from "node:assert";
import { bookingStatusUpdate } from "./booking-status-update";

test("changing active status only changes status", () => {
  assert.deepEqual(bookingStatusUpdate({ status: "in_progress", loan_bike_id: "loan" }, "waiting_parts", "now"), {
    booking: { status: "waiting_parts" }, job: { status: "waiting_parts" },
  });
});
test("completion preserves completion and loan return timestamps", () => {
  assert.deepEqual(bookingStatusUpdate({ status: "in_progress", loan_bike_id: "loan" }, "completed", "now"), {
    booking: { status: "completed", loan_bike_returned_at: "now" }, job: { status: "completed", completed_at: "now" },
  });
});
test("explicit reopening clears completion and loan return", () => {
  assert.deepEqual(bookingStatusUpdate({ job_status: "completed", loan_bike_id: "loan" }, "in_progress", "now"), {
    booking: { status: "in_progress", loan_bike_returned_at: null }, job: { status: "in_progress", completed_at: null },
  });
});