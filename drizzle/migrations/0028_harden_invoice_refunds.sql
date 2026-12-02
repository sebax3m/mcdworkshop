DROP POLICY "Staff can add refunds" ON public.invoice_refunds;
DROP POLICY "Staff can view refunds" ON public.invoice_refunds;

CREATE POLICY "Staff can view refunds"
ON public.invoice_refunds FOR SELECT TO authenticated
USING (private.is_staff((select auth.uid())));

REVOKE INSERT ON public.invoice_refunds FROM authenticated;
ALTER FUNCTION public.create_invoice_refund(uuid, numeric, text, date, text, text) SECURITY DEFINER;

CREATE FUNCTION public.guard_invoice_refund_document()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.refund_of_invoice_id IS NOT NULL AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
      RAISE EXCEPTION 'Refund documents can only be created by the validated refund operation';
    END IF;
  ELSIF (OLD.refund_of_invoice_id IS NOT NULL OR NEW.refund_of_invoice_id IS NOT NULL)
    AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Refund documents are fixed accounting records and cannot be edited';
  END IF;
  IF NEW.refund_of_invoice_id = NEW.id THEN
    RAISE EXCEPTION 'An invoice cannot refund itself';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_guard_invoice_refund_document
BEFORE INSERT OR UPDATE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_refund_document();

CREATE FUNCTION public.guard_invoice_refund_payment_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
DECLARE
  v_remaining numeric;
  v_refunded numeric;
BEGIN
  SELECT COALESCE(sum(p.amount), 0) INTO v_remaining
  FROM public.invoice_payments AS p
  WHERE p.invoice_id = OLD.invoice_id AND p.id <> OLD.id;
  IF TG_OP = 'UPDATE' AND NEW.invoice_id = OLD.invoice_id THEN
    v_remaining := v_remaining + COALESCE(NEW.amount, 0);
  END IF;
  SELECT COALESCE(sum(r.amount), 0) INTO v_refunded
  FROM public.invoice_refunds AS r WHERE r.invoice_id = OLD.invoice_id;
  IF v_refunded > round(v_remaining, 2) THEN
    RAISE EXCEPTION 'This payment change would leave refunds greater than recorded payments';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE TRIGGER trg_guard_invoice_refund_payment_capacity
BEFORE DELETE OR UPDATE ON public.invoice_payments
FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_refund_payment_capacity();

REVOKE ALL ON FUNCTION public.guard_invoice_refund_document() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_invoice_refund_document() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_invoice_refund_payment_capacity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_invoice_refund_payment_capacity() TO authenticated, service_role;