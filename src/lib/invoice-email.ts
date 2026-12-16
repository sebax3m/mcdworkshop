import { z } from "zod";

export const COMPANY_EMAIL = "workshopmcd@gmail.com";
export const MAX_INVOICE_PDF_BYTES = 6 * 1024 * 1024;
export const invoicePdfSchema = z.string().min(1).max(MAX_INVOICE_PDF_BYTES * 4 / 3)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Invalid PDF encoding")
  .refine((value) => value.length % 4 === 0 && value.startsWith("JVBERi0"), "A PDF attachment is required");
export const invoiceEmailSchema = z.object({
  invoiceId: z.string().uuid(),
  to: z.string().trim().email().max(254).refine((s) => !/[\r\n]/.test(s)),
  subject: z.string().trim().min(1).max(200).refine((s) => !/[\r\n]/.test(s)),
  message: z.string().trim().min(1).max(20000),
  pdfBase64: invoicePdfSchema,
});

export function invoicePdfFilename(invoiceNumber: string) {
  return `${invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
}

export async function invoicePdfBase64(blob: Blob) {
  if (blob.size > MAX_INVOICE_PDF_BYTES) throw new Error("The invoice PDF exceeds 6 MB. Reduce the invoice photos before sending.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return invoicePdfSchema.parse(btoa(binary));
}

export function authorizeInvoiceRecipient(to: string, saved: string | null, isAdmin: boolean) {
  if (!isAdmin && to.toLowerCase() !== saved?.trim().toLowerCase()) {
    throw new Error("Only administrators can send to a different or new customer email address.");
  }
}

function base64(value: string) {
  return btoa(Array.from(new TextEncoder().encode(value), (b) => String.fromCharCode(b)).join(""));
}

function encodedBody(value: string) {
  return base64(value).match(/.{1,76}/g)?.join("\r\n") ?? "";
}

export function invoiceEmailRaw(to: string, subject: string, message: string, attachment: { filename: string; pdfBase64: string }) {
  const html = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>\r\n");
  const boundary = crypto.randomUUID();
  const mixedBoundary = crypto.randomUUID();
  const filename = invoicePdfFilename(attachment.filename.replace(/\.pdf$/i, ""));
  const pdfBase64 = invoicePdfSchema.parse(attachment.pdfBase64);
  const encodedSubject = /^[\x00-\x7F]*$/.test(subject) ? subject : `=?UTF-8?B?${base64(subject)}?=`;
  const raw = [
    `From: Motorcycle Doctors <${COMPANY_EMAIL}>`, `To: ${to}`, `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`, "",
    `--${mixedBoundary}`, `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
    `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", encodedBody(message),
    `--${boundary}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", encodedBody(html),
    `--${boundary}--`,
    "", `--${mixedBoundary}`, `Content-Type: application/pdf; name="${filename}"`,
    `Content-Disposition: attachment; filename="${filename}"`, "Content-Transfer-Encoding: base64", "",
    pdfBase64.match(/.{1,76}/g)?.join("\r\n") ?? "",
    `--${mixedBoundary}--`, "",
  ].join("\r\n");
  return base64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}