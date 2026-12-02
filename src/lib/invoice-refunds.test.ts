import { test } from "node:test";
import { strict as assert } from "node:assert";
import { refundableAmount, refundAmountError, refundDocumentTotals } from "./invoice-refunds";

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
