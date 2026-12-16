CREATE TABLE public.invoice_email_sends (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
 recipient text NOT NULL,
 subject text NOT NULL,
 sent_by uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending',
 gmail_message_id text,
 sent_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.invoice_email_sends TO authenticated;
GRANT ALL ON public.invoice_email_sends TO service_role;
ALTER TABLE public.invoice_email_sends ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read accessible invoice email history" ON public.invoice_email_sends FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.invoices WHERE invoices.id = invoice_email_sends.invoice_id));
CREATE INDEX invoice_email_sends_invoice_date_idx ON public.invoice_email_sends(invoice_id, created_at DESC, id DESC);
CREATE INDEX invoice_email_sends_sent_by_idx ON public.invoice_email_sends(sent_by);