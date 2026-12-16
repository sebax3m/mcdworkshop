import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeInvoiceRecipient, invoiceEmailSchema, invoicePdfFilename } from "./invoice-email";

export const sendInvoiceEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => invoiceEmailSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: invoice, error } = await context.supabase.from("invoices")
      .select("id, invoice_number, is_insurance, customers(email)").eq("id", data.invoiceId).maybeSingle();
    if (error || !invoice) throw new Error("Invoice not found or access denied.");
    if (invoice.is_insurance) throw new Error("Email is not available for insurance invoices.");
    const { data: role, error: roleError } = await context.supabase.from("user_roles")
      .select("role").eq("user_id", context.userId).eq("role", "admin").maybeSingle();
    if (roleError) throw new Error("Unable to verify email permissions.");
    authorizeInvoiceRecipient(data.to, invoice.customers?.email ?? null, !!role);
    const apiKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["GOOGLE_MAIL_API_KEY"];
    if (!apiKey || !connectionKey) return { ok: false as const, error: "The company Gmail connection is not configured. Connect Gmail and try again." };
    const { deliverInvoiceEmail } = await import("./invoice-email.server");
    return deliverInvoiceEmail({ ...data, filename: invoicePdfFilename(invoice.invoice_number) }, { apiKey, connectionKey });
  });