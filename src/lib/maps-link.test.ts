import { test } from "node:test";
import { strict as assert } from "node:assert";
import { googleMapsSearchUrl } from "./maps-link";

test("builds the plain search link with only the encoded address", () => {
  assert.equal(
    googleMapsSearchUrl("1 Test Street, Auckland"),
    "https://www.google.com/maps/search/?api=1&query=1%20Test%20Street%2C%20Auckland",
  );
});

test("encodes characters that would otherwise add parameters", () => {
  assert.equal(
    googleMapsSearchUrl("5 A&B Rd #2?key=x"),
    "https://www.google.com/maps/search/?api=1&query=5%20A%26B%20Rd%20%232%3Fkey%3Dx",
  );
});

test("returns no link when there is no address", () => {
  assert.equal(googleMapsSearchUrl("   "), null);
  assert.equal(googleMapsSearchUrl(null), null);
  assert.equal(googleMapsSearchUrl(undefined), null);
});
