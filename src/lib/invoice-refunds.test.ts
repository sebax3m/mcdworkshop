import { test } from "node:test";
import { strict as assert } from "node:assert";
import { refundableAmount, refundAmountError, refundDocumentTotals, creditNoteReasonError, creditNoteDetails, invoicePaymentTotals } from "./invoice-refunds";

test("an unpaid $1,000 invoice still shows its $1,000 invoice total", () => {
  assert.deepEqual(invoicePaymentTotals(1000, 0, 0), {
    invoiceTotal: 1000, totalPaid: 0, totalRefunded: 0, netPaid: 0,
  });
});

test("refunds do not replace the original invoice total with net payments", () => {
  assert.deepEqual(invoicePaymentTotals(184.90, 184.90, 125), {
    invoiceTotal: 184.90, totalPaid: 184.90, totalRefunded: 125, netPaid: 59.90,
  });
});

test("a $100 payment with a $40 refund leaves exactly $60 refundable", () => {
  assert.equal(refundableAmount(100, 40), 60);
  assert.equal(refundAmountError(60, 100, 40), null);
});

test("a refund cannot exceed the remaining paid amount", () => {
  assert.equal(refundAmountError(60.01, 100, 40), "Refund cannot exceed the available $60.00");
});

test("a second refund is rejected after the full paid amount was refunded", () => {
  assert.equal(refundableAmount(100, 100), 0);
  assert.equal(refundAmountError(1, 100, 100), "There is no paid amount available to refund");
});

test("a partial refund creates a negative $20 document with the correct GST split", () => {
  assert.deepEqual(refundDocumentTotals(20), { total: -20, gst: -2.61, subtotal: -17.39 });
});

test("zero, negative and sub-cent refund amounts are rejected", () => {
  assert.equal(refundAmountError(0, 100, 0), "Enter a refund amount greater than zero");
  assert.equal(refundAmountError(-5, 100, 0), "Enter a refund amount greater than zero");
  assert.equal(refundAmountError(10.005, 100, 0), "Use no more than two decimal places");
});

test("a $1,000 paid invoice with a $250 credit retains $750", () => {
  assert.equal(refundableAmount(1000, 250), 750);
  assert.deepEqual(refundDocumentTotals(250), { total: -250, gst: -32.61, subtotal: -217.39 });
});

test("invoice 01289 retains $59.90 from $184.90 paid less $125 refunded", () => {
  assert.equal(refundableAmount(184.90, 125), 59.90);
});

test("a full $1,000 credit reverses the full amount and its GST", () => {
  assert.equal(refundableAmount(1000, 1000), 0);
  assert.deepEqual(refundDocumentTotals(1000), { total: -1000, gst: -130.43, subtotal: -869.57 });
});

test("a credit note requires a nonempty reason", () => {
  assert.equal(creditNoteReasonError("  "), "Enter a reason for the credit note");
  assert.equal(creditNoteReasonError("Returned front tyre"), null);
});

test("copied customer and motorcycle details remain fixed after live records change", () => {
  const snapshot = { customer_details: { first_name: "Lee" }, motorcycle_details: { rego: "ABC123" }, job_details: { job_number: 207 } };
  assert.deepEqual(creditNoteDetails(snapshot, { first_name: "Changed" }, { rego: "XYZ999" }), {
    customer: { first_name: "Lee" }, motorcycle: { rego: "ABC123" }, job: { job_number: 207 },
  });
  assert.deepEqual(snapshot.customer_details, { first_name: "Lee" });
});

test("an original without a motorcycle does not acquire one on the credit note", () => {
  assert.equal(creditNoteDetails({ motorcycle_details: null }, null, { rego: "XYZ999" }).motorcycle, null);
});
