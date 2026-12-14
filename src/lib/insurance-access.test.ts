import { test } from "node:test";
import assert from "node:assert/strict";
import { canAccessInsurance } from "./insurance-access";

test("George's existing account can access Insurance", () => {
  assert.equal(canAccessInsurance("adbc59b6-db6c-4986-af93-3c0ce21ab353"), true);
});

test("other accounts have no Insurance exception, including administrators", () => {
  assert.equal(canAccessInsurance("00000000-0000-4000-8000-000000000001"), false);
  assert.equal(canAccessInsurance(null), false);
  assert.equal(canAccessInsurance(undefined), false);
});