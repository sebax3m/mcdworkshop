CREATE OR REPLACE FUNCTION public.trg_insurance_job_calendar_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE j public.jobs%ROWTYPE; b public.motorcycles%ROWTYPE;
BEGIN
  IF NEW.job_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = NEW.job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Linked insurance job is not accessible'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE job_id = j.id) THEN RETURN NEW; END IF;
  SELECT * INTO b FROM public.motorcycles WHERE id = j.motorcycle_id;
  INSERT INTO public.bookings (customer_id, motorcycle_id, job_id, service_type, scheduled_date, estimated_hours, assigned_tech_id, rego, vin, mileage, notes, instructions, status, created_by)
  VALUES (j.customer_id, j.motorcycle_id, j.id, 'Collision Repair', (j.created_at AT TIME ZONE 'Pacific/Auckland')::date, j.estimated_hours, coalesce(j.assigned_tech_id, j.technician_id), b.rego, b.vin, coalesce(j.odometer,b.mileage), concat_ws(' · ', 'Insurance claim ' || NEW.claim_number, NEW.insurer_name), j.description, CASE WHEN j.status = 'completed' THEN 'completed' ELSE 'booked' END, coalesce(auth.uid(),j.created_by));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_insurance_job_calendar_reference() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER insurance_job_calendar_reference AFTER INSERT OR UPDATE OF job_id ON public.insurance_claims FOR EACH ROW EXECUTE FUNCTION public.trg_insurance_job_calendar_reference();