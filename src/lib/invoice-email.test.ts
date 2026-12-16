import { test } from "node:test";
import { strict as assert } from "node:assert";
import { authorizeInvoiceRecipient, invoiceEmailSchema, invoiceEmailRaw, invoicePdfFilename, MAX_INVOICE_PDF_BYTES } from "./invoice-email";
import { deliverInvoiceEmail, deliverRecordedInvoiceEmail } from "./invoice-email.server";

const pdfBytes = Buffer.from("%PDF-1.7\nexample invoice\n%%EOF\n");
const input = { invoiceId: "803c468e-0ce9-4ee4-a930-b74876e22a79", to: "customer@example.com", subject: "Invoice — MCD", message: "Hi José,\nTotal $1300.45 <script>", pdfBase64: pdfBytes.toString("base64"), filename: "MCD-2026-01323.pdf" };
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
  const raw = Buffer.from(invoiceEmailRaw(input.to, input.subject, input.message, input), "base64url").toString("utf8");
  assert.match(raw, /From: Motorcycle Doctors <workshopmcd@gmail.com>/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /multipart\/alternative/);
  assert.ok(raw.replace(/\r\n/g, "").includes(Buffer.from(input.message).toString("base64")));
  assert.ok(raw.replace(/\r\n/g, "").includes(Buffer.from("Hi José,<br>\r\nTotal $1300.45 &lt;script&gt;").toString("base64")));
});
test("invoice PDF is an intact MIME attachment alongside the message", () => {
  const raw = Buffer.from(invoiceEmailRaw(input.to, input.subject, input.message, input), "base64url").toString("utf8");
  assert.match(raw, /Content-Type: multipart\/mixed/);
  assert.match(raw, /Content-Type: application\/pdf; name="MCD-2026-01323.pdf"/);
  assert.match(raw, /Content-Disposition: attachment; filename="MCD-2026-01323.pdf"/);
  const encoded = raw.split('Content-Disposition: attachment; filename="MCD-2026-01323.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1]?.split("\r\n--")[0];
  assert.ok(encoded);
  assert.deepEqual(Buffer.from(encoded, "base64"), pdfBytes);
});
test("emails cannot be sent without a valid bounded PDF attachment", () => {
  for (const pdfBase64 of [undefined, "", "not a PDF", Buffer.from("not a PDF").toString("base64"), "JVBERi0" + "A".repeat(MAX_INVOICE_PDF_BYTES * 4 / 3)]) {
    assert.equal(invoiceEmailSchema.safeParse({ ...input, pdfBase64 }).success, false);
  }
  assert.equal(invoiceEmailSchema.safeParse(input).success, true);
});
test("attachment filenames cannot inject email headers", () => {
  assert.equal(invoicePdfFilename('MCD-01323\r\n"bad'), "MCD-01323___bad.pdf");
});
test("Gmail success is only returned after a message ID is confirmed", async () => {
  let calls = 0;
  const mock: typeof fetch = async (_url, options) => {
    calls++;
    assert.equal(options?.method, "POST");
    assert.match(String(options?.body), /raw/);
    const body = JSON.parse(String(options?.body)) as { raw: string };
    assert.match(Buffer.from(body.raw, "base64url").toString("utf8"), /Content-Disposition: attachment/);
    return Response.json({ id: "test-message" });
  };
  assert.deepEqual(await deliverInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, mock), { ok: true, messageId: "test-message" });
  assert.equal(calls, 1);
  const failure: typeof fetch = async () => new Response("insufficient authentication scopes", { status: 403 });
  assert.equal((await deliverInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, failure)).ok, false);
});
test("history records the recipient and only marks Gmail-confirmed emails as sent", async () => {
  const events: string[] = [];
  const history = {
    reserve: async () => { events.push(`reserved:${input.to}`); return "history-id"; },
    complete: async (id: string, result: Awaited<ReturnType<typeof deliverInvoiceEmail>>) => { events.push(`${id}:${result.ok ? result.messageId : "failed"}`); },
  };
  await deliverRecordedInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, history, async () => { events.push("gmail"); return Response.json({ id: "confirmed" }); });
  assert.deepEqual(events, [`reserved:${input.to}`, "gmail", "history-id:confirmed"]);
  events.length = 0;
  await deliverRecordedInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, history, async () => Response.json({}));
  assert.deepEqual(events, [`reserved:${input.to}`, "history-id:failed"]);
});
test("failure to reserve history prevents sending; history update failure does not invite resending", async () => {
  let requests = 0;
  const mock: typeof fetch = async () => { requests++; return Response.json({ id: "confirmed" }); };
  await assert.rejects(deliverRecordedInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, {
    reserve: async () => { throw new Error("history unavailable"); }, complete: async () => {},
  }, mock));
  assert.equal(requests, 0);
  const result = await deliverRecordedInvoiceEmail(input, { apiKey: "test", connectionKey: "test" }, {
    reserve: async () => "history-id", complete: async () => { throw new Error("update unavailable"); },
  }, mock);
  assert.equal(result.ok, true);
  assert.match(result.warning ?? "", /do not resend/);
  assert.equal(requests, 1);
});