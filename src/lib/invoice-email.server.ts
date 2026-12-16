import { invoiceEmailRaw } from "./invoice-email";

export async function deliverInvoiceEmail(
  input: { to: string; subject: string; message: string; pdfBase64: string; filename: string },
  credentials: { apiKey: string; connectionKey: string },
  request: typeof fetch = fetch,
) {
  const response = await request("https://connector-gateway.lovable.dev/google_mail/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${credentials.apiKey}`, "X-Connection-Api-Key": credentials.connectionKey, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: invoiceEmailRaw(input.to, input.subject, input.message, input) }),
  });
  if (!response.ok) {
    const details = await response.text();
    console.error(`Gmail send failed [${response.status}]: ${details}`);
    return { ok: false as const, error: `Gmail could not send this email (${response.status}). Check the company Gmail connection and try again.` };
  }
  const result = await response.json() as { id?: string };
  if (!result.id) return { ok: false as const, error: "Gmail did not confirm delivery. Check Sent in the company Gmail before trying again." };
  return { ok: true as const };
}