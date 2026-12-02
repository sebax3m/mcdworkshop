CREATE OR REPLACE FUNCTION public.invoice_credit_snapshot(p_original public.invoices, p_reason text, p_method text, p_date date, p_reference text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = 'public' AS $function$
SELECT jsonb_build_object(
'document_type', 'credit_note', 'refund_for', p_original.invoice_number,
'original_invoice_id', p_original.id, 'original_invoice_snapshot', COALESCE(p_original.snapshot, '{}'::jsonb),
'original_invoice_notes', p_original.notes, 'original_invoice_date', COALESCE(p_original.invoice_date, p_original.created_at::date),
'customer_details', to_jsonb(c), 'motorcycle_details', to_jsonb(m), 'job_details', to_jsonb(j), 'original_job_id', p_original.job_id,
'bill_to_name', COALESCE(p_original.snapshot->>'bill_to_name', CASE WHEN p_original.is_insurance THEN p_original.insurer_name END, p_original.customer_name_snapshot, NULLIF(concat_ws(' ', c.first_name, c.last_name), '')),
'bill_to_detail', COALESCE(p_original.snapshot->>'bill_to_detail', CASE WHEN p_original.is_insurance THEN concat('Claim ref: ', p_original.insurer_claim_ref) ELSE concat_ws(E'\n', c.phone, c.email, c.address) END),
'technician_id', COALESCE(p_original.snapshot->>'technician_id', j.technician_id::text, j.assigned_tech_id::text),
'technician_name', t.full_name, 'refund_reason', p_reason, 'refund_method', p_method, 'refunded_on', p_date, 'refund_reference', NULLIF(btrim(p_reference), '')
)
FROM (SELECT 1) base
LEFT JOIN public.customers c ON c.id = p_original.customer_id
LEFT JOIN public.motorcycles m ON m.id = p_original.motorcycle_id
LEFT JOIN public.jobs j ON j.id = p_original.job_id
LEFT JOIN public.profiles t ON t.id = COALESCE(NULLIF(p_original.snapshot->>'technician_id', '')::uuid, j.technician_id, j.assigned_tech_id);
$function$;
REVOKE ALL ON FUNCTION public.invoice_credit_snapshot(public.invoices, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_credit_snapshot(public.invoices, text, text, date, text) TO service_role;

CREATE OR REPLACE FUNCTION public.create_invoice_refund(p_invoice_id uuid, p_amount numeric, p_method text, p_refunded_on date, p_reference text, p_reason text)
RETURNS TABLE(refund_invoice_id uuid, refund_invoice_number text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $function$
DECLARE
v_invoice public.invoices%ROWTYPE; v_paid numeric; v_refunded numeric; v_available numeric;
v_date date := COALESCE(p_refunded_on, CURRENT_DATE);
v_reason text := COALESCE(NULLIF(btrim(p_reason), ''), 'Refund requested');
v_year text := to_char(COALESCE(p_refunded_on, CURRENT_DATE), 'YYYY');
v_next integer; v_number text; v_id uuid; v_total numeric; v_gst numeric; v_subtotal numeric; v_description text;
BEGIN
IF NOT private.is_staff(auth.uid()) THEN RAISE EXCEPTION 'Only workshop staff can record refunds'; END IF;
IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN RAISE EXCEPTION 'Refund amount must be greater than zero with no more than two decimal places'; END IF;
IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Enter a reason for the credit note'; END IF;
IF p_method IS NULL OR p_method NOT IN ('cash', 'eftpos', 'transfer', 'card', 'other') THEN RAISE EXCEPTION 'Choose a valid refund method'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('invoice-refund:' || p_invoice_id::text));
SELECT i.* INTO v_invoice FROM public.invoices i WHERE i.id=p_invoice_id;
IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
IF v_invoice.refund_of_invoice_id IS NOT NULL OR lower(COALESCE(v_invoice.status, ''))='refund' THEN RAISE EXCEPTION 'A credit note cannot be refunded'; END IF;
IF lower(COALESCE(v_invoice.status, '')) IN ('quote', 'draft') THEN RAISE EXCEPTION 'Draft invoices and quotes cannot be refunded'; END IF;
SELECT COALESCE(sum(p.amount),0) INTO v_paid FROM public.invoice_payments p WHERE p.invoice_id=p_invoice_id;
SELECT COALESCE(sum(r.amount),0) INTO v_refunded FROM public.invoice_refunds r WHERE r.invoice_id=p_invoice_id;
v_available:=round(v_paid-v_refunded,2);
IF v_available<=0 THEN RAISE EXCEPTION 'There is no paid amount available to refund'; END IF;
IF p_amount>v_available THEN RAISE EXCEPTION 'Refund exceeds the available paid amount of $%',trim(to_char(v_available,'FM999999990.00')); END IF;
PERFORM pg_advisory_xact_lock(hashtext('invoice-credit-number:' || v_year));
SELECT COALESCE(max(substring(i.invoice_number from 'MCD-CN-[0-9]{4}-([0-9]+)')::integer),0)+1 INTO v_next FROM public.invoices i WHERE i.invoice_number LIKE 'MCD-CN-' || v_year || '-%';
v_number:='MCD-CN-' || v_year || '-' || lpad(v_next::text,5,'0');
v_total:=-round(p_amount,2); v_gst:=round(v_total*15/115,2); v_subtotal:=v_total-v_gst;
v_description:='Credit for ' || v_invoice.invoice_number || ' — ' || v_reason;
INSERT INTO public.invoices(invoice_number,customer_id,motorcycle_id,job_id,labour_total,parts_total,subtotal_excl_gst,gst,total,status,notes,snapshot,created_by,invoice_date,customer_name_snapshot,bike_snapshot,insurer_name,insurer_claim_ref,is_insurance,refund_of_invoice_id)
VALUES(v_number,v_invoice.customer_id,v_invoice.motorcycle_id,NULL,0,v_total,v_subtotal,v_gst,v_total,'refund',v_description || COALESCE(' · Reference: ' || NULLIF(btrim(p_reference),''),''),
public.invoice_credit_snapshot(v_invoice,v_reason,p_method,v_date,p_reference) || jsonb_build_object('line_items',jsonb_build_array(jsonb_build_object('kind','part','item_code','CREDIT','item_name','Credit','description',v_description,'quantity',1,'unit',v_total,'discount_pct',0))),
auth.uid(),v_date,v_invoice.customer_name_snapshot,v_invoice.bike_snapshot,v_invoice.insurer_name,v_invoice.insurer_claim_ref,v_invoice.is_insurance,p_invoice_id) RETURNING id INTO v_id;
INSERT INTO public.invoice_refunds(invoice_id,refund_invoice_id,amount,method,refunded_on,reference,reason,created_by) VALUES(p_invoice_id,v_id,p_amount,p_method,v_date,NULLIF(btrim(p_reference),''),v_reason,auth.uid());
RETURN QUERY SELECT v_id,v_number;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_invoice_refund(uuid,numeric,text,date,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_refund(uuid,numeric,text,date,text,text) TO authenticated,service_role;