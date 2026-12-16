import { z } from "zod";

export const COMPANY_EMAIL = "workshopmcd@gmail.com";
export const invoiceEmailSchema = z.object({
  invoiceId: z.string().uuid(),
  to: z.string().trim().email().max(254).refine((s) => !/[\r\n]/.test(s)),
  subject: z.string().trim().min(1).max(200).refine((s) => !/[\r\n]/.test(s)),
  message: z.string().trim().min(1).max(20000),
});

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

export function invoiceEmailRaw(to: string, subject: string, message: string) {
  const html = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>\r\n");
  const boundary = crypto.randomUUID();
  const encodedSubject = /^[\x00-\x7F]*$/.test(subject) ? subject : `=?UTF-8?B?${base64(subject)}?=`;
  const raw = [
    `From: Motorcycle Doctors <${COMPANY_EMAIL}>`, `To: ${to}`, `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0", `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
    `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", encodedBody(message),
    `--${boundary}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", encodedBody(html),
    `--${boundary}--`,
  ].join("\r\n");
  return base64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}