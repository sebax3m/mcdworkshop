import { test } from "node:test";
import assert from "node:assert/strict";
import { bikeDetailsDraft, bikeDetailsPatch, bookingBikeSnapshot } from "./book-in-bike-details";

test("changing rego updates motorcycle and book-in snapshot with the same normalized plate", () => {
  const patch = bikeDetailsPatch(bikeDetailsDraft({ rego: " ab c123 ", make: "Kawasaki", model: "ZZR1100", year: 1993 }));
  assert.equal(patch.rego, "ABC123");
  assert.equal(bookingBikeSnapshot(patch).rego, "ABC123");
});
test("CarJam numeric identifiers and fetched identity fields remain editable and saveable", () => {
  const patch = bikeDetailsPatch(bikeDetailsDraft({ rego: "NEW123", make: "Kawasaki", model: "ZZR1100", year: 1993, vin: 123456, color: "Green", wof_expiry: "2027-12-03", rego_expiry: "2027-06-03" }));
  assert.equal(patch.vin, "123456");
  assert.equal(patch.year, 1993);
  assert.equal(patch.wof_expiry, "2027-12-03");
  assert.deepEqual(bookingBikeSnapshot(patch), { rego: "NEW123", vin: "123456", color: "Green", wof_expiry: "2027-12-03" });
});
test("no-plate motorcycles clear the saved plate instead of retaining an old rego", () => {
  assert.equal(bikeDetailsPatch(bikeDetailsDraft({ make: "Honda", model: "CRF250", rego: "" })).rego, null);
});