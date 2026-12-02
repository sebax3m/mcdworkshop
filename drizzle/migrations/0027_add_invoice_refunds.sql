ALTER TABLE public.invoices
  ADD COLUMN refund_of_invoice_id uuid REFERENCES public.invoices(id) ON DELETE RESTRICT;

CREATE INDEX invoices_refund_of_invoice_id_idx ON public.invoices (refund_of_invoice_id);

CREATE TABLE public.invoice_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  refund_invoice_id uuid NOT NULL UNIQUE REFERENCES public.invoices(id) ON DELETE RESTRICT,
  amount numeric NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  refunded_on date NOT NULL DEFAULT CURRENT_DATE,
  reference text,
  reason text NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.invoice_refunds TO authenticated;
GRANT ALL ON public.invoice_refunds TO service_role;

ALTER TABLE public.invoice_refunds ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view refunds"
ON public.invoice_refunds FOR SELECT TO authenticated
USING (private.is_staff(auth.uid()));

CREATE POLICY "Staff can add refunds"
ON public.invoice_refunds FOR INSERT TO authenticated
WITH CHECK (private.is_staff(auth.uid()));

CREATE INDEX invoice_refunds_invoice_id_idx ON public.invoice_refunds (invoice_id);
CREATE INDEX invoice_refunds_refunded_on_idx ON public.invoice_refunds (refunded_on);

CREATE FUNCTION public.create_invoice_refund(
  p_invoice_id uuid,
  p_amount numeric,
  p_method text,
  p_refunded_on date,
  p_reference text,
  p_reason text
)
RETURNS TABLE (refund_invoice_id uuid, refund_invoice_number text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_paid numeric;
  v_refunded numeric;
  v_available numeric;
  v_date date := COALESCE(p_refunded_on, CURRENT_DATE);
  v_reason text := COALESCE(NULLIF(btrim(p_reason), ''), 'Refund requested');
  v_year text := to_char(COALESCE(p_refunded_on, CURRENT_DATE), 'YYYY');
  v_next integer;
  v_number text;
  v_id uuid;
  v_total numeric;
  v_gst numeric;
  v_subtotal numeric;
  v_description text;
BEGIN
  IF NOT private.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only workshop staff can record refunds';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be greater than zero';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'eftpos', 'transfer', 'card', 'other') THEN
    RAISE EXCEPTION 'Choose a valid refund method';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('invoice-refund:' || p_invoice_id::text));

  SELECT i.* INTO v_invoice FROM public.invoices AS i WHERE i.id = p_invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;
  IF v_invoice.refund_of_invoice_id IS NOT NULL OR lower(COALESCE(v_invoice.status, '')) = 'refund' THEN
    RAISE EXCEPTION 'A refund document cannot be refunded';
  END IF;
  IF lower(COALESCE(v_invoice.status, '')) = 'quote' THEN
    RAISE EXCEPTION 'Quotes cannot be refunded';
  END IF;

  SELECT COALESCE(sum(p.amount), 0) INTO v_paid
  FROM public.invoice_payments AS p WHERE p.invoice_id = p_invoice_id;
  SELECT COALESCE(sum(r.amount), 0) INTO v_refunded
  FROM public.invoice_refunds AS r WHERE r.invoice_id = p_invoice_id;
  v_available := round(v_paid - v_refunded, 2);

  IF v_available <= 0 THEN
    RAISE EXCEPTION 'There is no paid amount available to refund';
  END IF;
  IF round(p_amount, 2) > v_available THEN
    RAISE EXCEPTION 'Refund exceeds the available paid amount of $%', trim(to_char(v_available, 'FM999999990.00'));
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('invoice-refund-number:' || v_year));
  SELECT COALESCE(max(substring(i.invoice_number from 'MCD-R-[0-9]{4}-([0-9]+)')::integer), 0) + 1
  INTO v_next
  FROM public.invoices AS i
  WHERE i.invoice_number LIKE 'MCD-R-' || v_year || '-%';
  v_number := 'MCD-R-' || v_year || '-' || lpad(v_next::text, 5, '0');

  v_total := -round(p_amount, 2);
  v_gst := round(v_total * 15 / 115, 2);
  v_subtotal := v_total - v_gst;
  v_description := 'Refund for ' || v_invoice.invoice_number || ' — ' || v_reason;

  INSERT INTO public.invoices (
    invoice_number, customer_id, motorcycle_id, job_id,
    labour_total, parts_total, subtotal_excl_gst, gst, total,
    status, notes, snapshot, created_by, invoice_date,
    customer_name_snapshot, bike_snapshot, insurer_name,
    insurer_claim_ref, is_insurance, refund_of_invoice_id
  ) VALUES (
    v_number, v_invoice.customer_id, v_invoice.motorcycle_id, NULL,
    0, v_total, v_subtotal, v_gst, v_total,
    'refund', v_description || COALESCE(' · Reference: ' || NULLIF(btrim(p_reference), ''), ''),
    jsonb_build_object(
      'refund_for', v_invoice.invoice_number,
      'line_items', jsonb_build_array(jsonb_build_object(
        'kind', 'part', 'item_code', 'REFUND', 'item_name', 'Refund',
        'description', v_description, 'quantity', 1, 'unit', v_total, 'discount_pct', 0
      ))
    ),
    auth.uid(), v_date, v_invoice.customer_name_snapshot, v_invoice.bike_snapshot,
    v_invoice.insurer_name, v_invoice.insurer_claim_ref, v_invoice.is_insurance, p_invoice_id
  ) RETURNING id INTO v_id;

  INSERT INTO public.invoice_refunds (
    invoice_id, refund_invoice_id, amount, method, refunded_on, reference, reason, created_by
  ) VALUES (
    p_invoice_id, v_id, round(p_amount, 2), p_method, v_date,
    NULLIF(btrim(p_reference), ''), v_reason, auth.uid()
  );

  RETURN QUERY SELECT v_id, v_number;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_invoice_refund(uuid, numeric, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_refund(uuid, numeric, text, date, text, text) TO authenticated, service_role;