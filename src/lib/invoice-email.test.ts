import { test } from "node:test";
import { strict as assert } from "node:assert";
import { authorizeInvoiceRecipient, invoiceEmailSchema, invoiceEmailRaw } from "./invoice-email";
import { deliverInvoiceEmail } from "./invoice-email.server";

const input = { invoiceId: "803c468e-0ce9-4ee4-a930-b74876e22a79", to: "customer@example.com", subject: "Invoice — MCD", message: "Hi José,\nTotal $1300.45 <script>" };
test("a missing customer email can be supplied by an administrator", () => {
  assert.doesNotThrow(() => authorizeInvoiceRecipient(input.to, null, true));
  assert.throws(() => authorizeInvoiceRecipient(input.to, null, false));
});
test("staff can only send to the saved customer recipient", () => {
  assert.doesNotThrow(() => authorizeInvoiceRecipient(input.to, "CUSTOMER@example.com", false));
  assert.throws(() => authorizeInvoiceRecipient("other@example.com", input.to, false));
});
test("invalid addresses and injected headers cannot be sent", () => {
  for (const to of ["", "invalid", "a@example.com\r\nBcc: other@example.com"]) {
    assert.equal(invoiceEmailSchema.safeParse({ ...input, to }).success, false);
  }
  assert.equal(invoiceEmailSchema.safeParse({ ...input, subject: "Invoice\r\nBcc: other@example.com" }).success, false);
});
test("company sender and UTF-8 message use safe plain and HTML alternatives", () => {
  const raw = Buffer.from(invoiceEmailRaw(input.to, input.subject, input.message), "base64url").toString("utf8");
  assert.match(raw, /From: Motorcycle Doctors <workshopmcd@gmail.com>/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /multipart\/alternative/);
  assert.ok(raw.replace(/\r\n/g, "").includes(Buffer.from(input.message).toString("base64")));
  assert.ok(raw.replace(/\r\n/g, "").includes(Buffer.from("Hi José,<br>\r\nTotal $1300.45 &lt;script&gt;").toString("base64")));
});
test("Gmail success is only returned after a message ID is confirmed", async () => {
  let calls = 0;
  const mock: typeof fetch = async (_url, options) => {
    calls++;
    assert.equal(options?.method, "POST");
    assert.match(String(options?.body), /raw/);
    return Response.json({ id: "test-message" });
  };
  assert.deepEqual(await deliverInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, mock), { ok: true });
  assert.equal(calls, 1);
  const failure: typeof fetch = async () => new Response("insufficient authentication scopes", { status: 403 });
  assert.equal((await deliverInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, failure)).ok, false);
});