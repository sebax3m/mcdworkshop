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
  return { ok: true as const, messageId: result.id };
}

// Reserve the audit row before contacting Gmail; never ask to resend a confirmed email.
export async function deliverRecordedInvoiceEmail(
  input: Parameters<typeof deliverInvoiceEmail>[0],
  credentials: Parameters<typeof deliverInvoiceEmail>[1],
  history: {
    reserve: () => Promise<string>;
    complete: (id: string, result: Awaited<ReturnType<typeof deliverInvoiceEmail>>) => Promise<void>;
  },
  request: typeof fetch = fetch,
) {
  const id = await history.reserve();
  const result = await deliverInvoiceEmail(input, credentials, request);
  try {
    await history.complete(id, result);
  } catch (error) {
    console.error("Invoice email history update failed", error);
    if (result.ok) return { ...result, warning: "Email sent, but its history could not be updated. Check company Gmail Sent; do not resend." };
  }
  return { ...result, warning: null };
}