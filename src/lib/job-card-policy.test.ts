import { test } from "node:test";
import { strict as assert } from "node:assert";
import { jobCardPolicy } from "./job-card-policy";

test("collision repair is for hour tracking without inspection or work performed", () => {
  const policy = jobCardPolicy("Collision Repair — MD-INS-2026-00020", false);
  assert.equal(policy.inspection, false);
  assert.equal(policy.workPerformed, false);
});
test("insurance linkage keeps the tracking layout even when the job title changes", () => {
  const policy = jobCardPolicy("Repair fuel tank", true);
  assert.equal(policy.inspection, false);
  assert.equal(policy.workPerformed, false);
  assert.equal(policy.tuning, false);
});
test("collision damage reports are removed from job cards", () => {
  assert.equal(jobCardPolicy("Collision Repair", true).damageReport, false);
});
test("ordinary annual service retains inspection and work performed", () => {
  const policy = jobCardPolicy("Annual Service", false);
  assert.equal(policy.inspection, true);
  assert.equal(policy.workPerformed, true);
});